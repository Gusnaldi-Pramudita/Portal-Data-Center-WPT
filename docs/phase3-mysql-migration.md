# WPTech Phase 3A — Oracle MySQL 8.4 LTS Architecture & Data Migration Plan

Dokumen ini mendefinisikan transisi database target dari MariaDB (`wptech-mariadb`, sistem legacy sementara) menuju **Oracle MySQL 8.4 LTS** (`wptech-mysql-staging`) secara terisolasi, tanpa menyentuh `portal.json`, `wptech_portal_staging.sessions`, maupun backup Phase 2 yang aktif.

## 1. Arsitektur Oracle MySQL 8.4 LTS

- **Service MySQL Terisolasi (`billing-api/docker-compose.mysql.staging.yml`):**
  - Container: `wptech-mysql-staging` (`mysql:8.4`) dengan volume baru `wptech_mysql_staging_data` (tidak pernah memakai volume MariaDB).
  - Jaringan: hanya `wptech_db_network` (`expose: ["3306"]`, tanpa publikasi port 3306 ke host).
  - Konfigurasi (`billing-api/docker/mysql/my.cnf`): `utf8mb4` / `utf8mb4_unicode_ci`, `sql_mode=STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION`, `InnoDB`, `local_infile=0`, batas memori/CPU terdefinisi.
  - Kredensial terpisah: `MYSQL_ROOT_PASSWORD`, user aplikasi (`wptech_billing_staging`), dan user backup *least-privilege* (`wptech_billing_backup`: `SELECT, LOCK TABLES, SHOW VIEW, TRIGGER` hanya pada `wptech_billing_staging.*`, disimpan di `/etc/wptech/billing-backup-mysql.cnf` mode `0600 root:root`).
- **Laravel Billing (`billing-api/docker-compose.staging.yml`):**
  - Web PHP-FPM (`wptech-billing-staging`), Nginx unprivileged (`wptech-billing-web-staging`), worker (`wptech-billing-worker-staging`), dan profil scheduler semuanya memakai `DB_CONNECTION=mysql` dan `DB_HOST=wptech-mysql-staging`, dengan `MAIL_MAILER=log` serta volume PDF privat `wptech_billing_staging_pdfs`.

## 2. Laporan Kompatibilitas Migrasi Laravel ke MySQL 8.4

Seluruh migrasi di `billing-api/database/migrations/` kompatibel dengan Oracle MySQL 8.4 LTS:
- Panjang indeks `utf8mb4`: kolom terindeks terpanjang (`email`, `billing_email`) adalah `varchar(255)` (`1020` byte; gabungan `customer_id + email` = `1028` byte), jauh di bawah batas `3072` byte InnoDB.
- Tipe `json` (`billing_audit_logs.old_values` & `new_values`) didukung native oleh MySQL 8.4.
- `lockForUpdate()` pada `invoice_sequences`, `invoices`, dan `email_deliveries` menggunakan row-level InnoDB locking standar.
- Pengujian `RefreshDatabase` + seluruh 9 test `BillingFoundationTest` diverifikasi langsung terhadap container `mysql:8.4`.

## 3. Rencana Migrasi Data dari Express (`portal.json`) — Non-Destruktif

`portal.json` **tidak pernah diubah atau dihapus**; seluruh analisis awal berjalan *read-only* (`php artisan billing:analyze-legacy-invoices`).

1. **Users & Customer Accounts:**
   - `users` (`role=client`, `accountType=primary`) dipetakan ke `customers` (`external_customer_id = usr-...`), `customer_contacts`, `users`, dan `role_mappings` (`role=client`). Staff client dipetakan ke `customer_contacts` & `role_mappings` pada `customer_id` yang sama.
   - **Password Hash:** Express menggunakan Node `crypto.scryptSync` (`salt:hex`), sedangkan Laravel menggunakan `bcrypt`/`argon2id`. Selama transisi, sediakan verifier legacy sementara di Laravel yang memverifikasi hash `scrypt` pada login pertama lalu melakukan *re-hash* otomatis ke `Hash::make()`, atau lakukan reset password terkontrol untuk akun internal/pilot.
2. **Inventory & Infrastructure (`items`, `cabinets`, `servers`):**
   - Dimigrasikan pada fase modul operasional berikutnya dengan mempertahankan `external_id` (`itm-*`, `cab-*`, `srv-*`) serta relasi `customer_id` sebagai foreign key.
3. **Tickets, Approvals & Arrivals (`tickets`, `approvals`, `arrivals`):**
   - Mempertahankan ID historis (`SHT-2401`, dll.) sebagai `ticket_code` unik dan menautkan `requester_id` + `customer_id`.
4. **Invoices & Referensi PDF (`invoices`):**
   - `invoices[].id` (`INV-YYYY-XXXXXX`) disalin ke `invoices.invoice_number` (UNIQUE), status `"Belum dibayar"` -> `issued`, `"Lunas"` -> `paid` (`paid_idr = total_idr`), serta file PDF lama disalin ke disk privat `billing_pdfs` beserta `pdf_sha256`.
5. **Audit Activity (`activity`):**
   - Disalin secara *append-only* ke `billing_audit_logs` / log aktivitas dengan timestamp asli.
6. **Session & Auth State:**
   - **Jangan** memigrasikan isi tabel `wptech_portal_staging.sessions` secara langsung ke MySQL. Saat cutover autentikasi tiap modul, terbitkan sesi baru melalui Laravel dan invalidasi sesi lama secara bersih agar tidak terjadi ketidaksesuaian payload serialisasi antara `express-session` dan Laravel.

## 4. Backup & Restore MySQL + Offsite

- `backend/scripts/backup-billing-staging.js` mem-backup database `wptech_billing_staging` via `mysqldump --single-transaction --set-gtid-purged=OFF` pada `wptech-mysql-staging` dan volume `wptech_billing_staging_pdfs`, menghasilkan manifest SHA-256 yang diekspor terenkripsi `age` + `rclone` ke `wptech-cloud:WPTech-Portal/Backups/staging-billing` melalui `export-billing-offsite.js` / `backup-billing-offsite-staging.js` (fail-closed selama rantai TLS Nextcloud belum valid).
- `backend/scripts/restore-billing-smoke.js` menguji restore terisolasi menggunakan `mysql:8.4` (`--network none`, `--tmpfs`).
- Backup MariaDB Phase 2 (`wptech-staging-backup.timer`) tetap berjalan tanpa modifikasi sampai seluruh migrasi selesai diverifikasi.

## 5. Rencana Deployment Staging Aman & Rollback

- **Deployment:** Jalankan `docker-compose.mysql.staging.yml` terlebih dahulu hingga `wptech-mysql-staging` *healthy*, buat user backup *least-privilege*, jalankan `docker-compose.staging.yml`, jalankan `php artisan migrate --force` secara manual pada `wptech-billing-staging`, lalu verifikasi healthcheck sebelum membuka rute `/api/billing` di NPM.
- **Rollback:** Nonaktifkan rute `/api/billing` di NPM, hentikan container `wptech-billing-*` dan `wptech-mysql-staging` tanpa menghapus volume `wptech_mysql_staging_data` atau `wptech_billing_staging_pdfs`. Backend Express, `wptech-mariadb`, Zabbix, dan backup Phase 2 tetap beroperasi normal.
