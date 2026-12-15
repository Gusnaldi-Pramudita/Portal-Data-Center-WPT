# WPTech Billing API (`billing-api/`)

Service backend Laravel 13 (PHP 8.4-FPM + Nginx unprivileged) untuk sistem billing WPTech Data Center Portal. Service ini berjalan berdampingan secara inkremental dengan backend Express operasional (`wptech-backend-staging`) dan menggunakan database target **Oracle MySQL 8.4 LTS** terpisah (`wptech-mysql-staging`, database `wptech_billing_staging`).

## 1. Arsitektur & Hardening Staging

- **Web Front (`wptech-billing-web-staging`):** `nginxinc/nginx-unprivileged:1.27-alpine` (non-root UID `101`, `read_only: true`, `cap_drop: ALL`), hanya menyertakan folder `public/` (tidak memiliki akses ke `.env`, `storage/`, maupun `vendor/`), memblokir path sensitif (`/.env`, `/storage`, `/vendor`, `/config`), dan meneruskan FastCGI ke `wptech-billing-staging:9000`.
- **App Runtime (`wptech-billing-staging`):** `php:8.4-fpm-alpine` (non-root `www-data` UID `82`, `read_only: true`, `cap_drop: ALL`), terhubung ke `wptech_db_network` dan jaringan internal `wptech_billing_network` (tidak terekspos langsung ke `wptech_proxy_network`).
- **Worker & Scheduler (`wptech-billing-worker-staging` / profil `scheduler`):** Menggunakan image dan anchor environment yang sama (`MAIL_MAILER=log` di staging agar tidak pernah mengirim email nyata ke pelanggan).
- **Database Readiness & Volume Permissions:** `docker/entrypoint.sh` menyiapkan subdirektori pada `tmpfs` (`uid=82,gid=82`), memverifikasi hak tulis direktori PDF privat (`storage/app/private/billing/invoices`), dan menunggu kesiapan koneksi MariaDB sebelum start tanpa pernah menjalankan migrasi otomatis.

## 2. Isolasi dari Sistem Eksisting

- Tidak menyentuh database `wptech_portal_staging` (`sessions`), `data/portal.json`, maupun container `wptech-backend-staging`.
- Autentikasi/otorisasi billing (`role_mappings` untuk `admin`, `finance`, `client`) terpisah dari sesi Express sampai integrasi bridge autentikasi disetujui pada fase berikutnya.
- Tidak mengubah konfigurasi Zabbix maupun skrip backup Phase 2 yang sedang berjalan.

## 3. Prasyarat & Langkah Deployment Staging (Oleh Operator)

1. Jalankan service terisolasi `docker-compose.mysql.staging.yml` (`wptech-mysql-staging`, volume `wptech_mysql_staging_data`, tanpa port publik 3306) hingga status `healthy`, lalu buat user backup *least-privilege* khusus `wptech_billing_staging.*`.
2. Simpan konfigurasi sensitif di file root-only `/etc/wptech/billing-staging.env` (`0600 root:root`, berisi `BILLING_APP_KEY`, `BILLING_APP_URL`, `BILLING_DB_USER`, `BILLING_DB_PASSWORD`, `MYSQL_ROOT_PASSWORD`, dan `MAIL_MAILER=log`). Jangan simpan rahasia di Git atau Compose.
3. Validasi Compose, build image, dan jalankan container staging menggunakan `docker compose --env-file /etc/wptech/billing-staging.env -f docker-compose.staging.yml`.
4. Jalankan migrasi secara eksplisit dan terkontrol (`php artisan migrate --force` pada container `wptech-billing-staging`), lalu verifikasi healthcheck sebelum menambahkan rute `/api/billing` di Nginx Proxy Manager.

## 4. Backup, Offsite & Restore Terisolasi Billing

Database `wptech_billing_staging` dan volume `wptech_billing_staging_pdfs` **tidak** otomatis tercakup oleh timer backup Phase 2 eksisting. Gunakan skrip khusus:
- Backup lokal: `backend/scripts/backup-billing-staging.js` (memerlukan `/etc/wptech/billing-backup-mysql.cnf` mode `0600 root:root`).
- Ekspor offsite terenkripsi (`age` + `rclone`): `backend/scripts/export-billing-offsite.js --manifest <manifest>` (atau terjadwal via `backup-billing-offsite-staging.js`) ke `wptech-cloud:WPTech-Portal/Backups/staging-billing` (fail-closed sampai `WPTECH_NEXTCLOUD_OFFSITE_ENABLED=true` setelah rantai TLS Nextcloud valid).
- Uji restore terisolasi (MySQL 8.4 + PDF): `backend/scripts/restore-billing-smoke.js --manifest <manifest>` (menggunakan `MYSQL_ALLOW_EMPTY_PASSWORD=1`, `--network none`, dan `--tmpfs`).

## 5. Penyimpanan PDF Nextcloud WebDAV (Fase Transisi)

- Volume lokal `wptech_billing_staging_pdfs` tetap menjadi penyimpanan utama selama fase transisi.
- Sinkronisasi ke `WPTech-Portal/Billing/Invoices/` (`NEXTCLOUD_WEBDAV_ENABLED=false` secara default) hanya diaktifkan setelah rantai sertifikat TLS `https://cloud.wpt.net.id` valid tanpa `--no-check-certificate`.

## 5. Rollback

1. Nonaktifkan rute `/api/billing` di Nginx Proxy Manager.
2. Hentikan service `wptech-billing-web-staging`, `wptech-billing-staging`, dan `wptech-billing-worker-staging` tanpa menghapus volume `wptech_billing_staging_pdfs` maupun database `wptech_billing_staging`.
