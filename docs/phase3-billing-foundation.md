# WPTech Phase 3A — Laravel Billing Foundation, Migration & Backup Plan

Dokumen ini melengkapi fondasi `billing-api/` dengan arsitektur integrasi inkremental, strategi analisis/migrasi invoice historis dari `portal.json`, rencana backup & restore database billing serta PDF privat, dan prosedur deployment/rollback staging yang aman.

## 1. Diagram Arsitektur Implementasi

```mermaid
flowchart LR
  User["Browser (React + Vite SPA)"] --> NPM["Nginx Proxy Manager"]
  NPM -->|"/api/auth, /api/items, /api/tickets, /api/cabinets"| Express["wptech-backend-staging (Express)"]
  NPM -->|"/api/billing/*"| Laravel["wptech-billing-staging (Laravel API)"]
  Express -->|"portal.json"| VolApp[("wptech_staging_data")]
  Express -->|"sessions"| MariaDB[("wptech-mariadb: wptech_portal_staging")]
  Laravel -->|"customers, invoices, payments, jobs, audit"| BillingDB[("wptech-mariadb: wptech_billing_staging")]
  Laravel -->|"private PDF 0600"| VolPDF[("wptech_billing_staging_pdfs")]
  Worker["wptech-billing-worker-staging"] -->|"database queue"| BillingDB
  Worker -->|"Dev: Mailpit / Staging: log"| Mail["Mail Transport"]
```

## 2. Strategi Migrasi Invoice Historis (`portal.json`, Read-Only Analysis)

1. **Tahap Analisis Read-Only:** Gunakan `php artisan billing:analyze-legacy-invoices` yang membuka `data/portal.json` dalam mode *read-only* (`rb`) tanpa memodifikasi `portal.json` maupun menulis ke database.
2. **Pemetaan Data Historis (untuk Phase 3B/3C):**
   - `users` (`role=client`, `accountType=primary`) -> `customers` (`external_customer_id = usr-...`) + `role_mappings`.
   - `invoices[].id` (`INV-YYYY-XXXXXX`) dipertahankan di `invoices.invoice_number` (unik), sementara tagihan baru dari Laravel memakai `invoice_sequences` (`INV-YYYY-000001`, dst.) yang selalu memeriksa kolisi terhadap `invoices.invoice_number`.
   - Status historis `"Belum dibayar"` -> `issued` (`paid_idr = 0`), `"Lunas"` -> `paid` (`paid_idr = total_idr`, `paid_at` dari `portal.json`).
   - File PDF historis tidak ditimpa; hash SHA-256 dicatat saat disalin ke disk privat baru `billing_pdfs`.

## 3. Rencana Backup & Restore Database Billing + PDF Privat

- **Prinsip:** Tidak mengubah skrip backup Phase 2 yang sudah berjalan (`wptech-staging-backup.timer` dan `wptech-staging-offsite-backup.timer` tetap utuh).
- **Cakupan Tambahan Sebelum Go-Live Phase 3:**
  1. **Database `wptech_billing_staging`:** Gunakan skrip `backend/scripts/backup-billing-staging.js` dengan akun MariaDB *least-privilege* terpisah (`SELECT, LOCK TABLES, SHOW VIEW, TRIGGER` khusus `wptech_billing_staging.*`) dan file opsi root-only baru `/etc/wptech/billing-backup-mariadb.cnf` (`0600`). Dump terkompresi disimpan ke `/var/backups/wptech/staging-billing/` (`0700 root:root`).
  2. **Volume PDF Privat `wptech_billing_staging_pdfs`:** Diarsipkan oleh `backup-billing-staging.js` menggunakan helper container `--read-only --network none --user 82:82` dan diverifikasi dalam manifest SHA-256.
  3. **Uji Restore Terisolasi:** Jalankan `backend/scripts/restore-billing-smoke.js --manifest <manifest>` untuk menguji restore SQL `wptech_billing_staging` ke container MariaDB sementara (`--network none`, `--tmpfs`) sebelum mengaktifkan billing staging secara penuh.

## 4. Deployment Staging yang Aman (Belum Dijalankan)

1. Siapkan database `wptech_billing_staging` dan user khusus di `wptech-mariadb` tanpa menyentuh `wptech_portal_staging`.
2. Siapkan env file root-only `/etc/wptech/billing-staging.env` (`0600`) dengan `MAIL_MAILER=log`, `BILLING_APP_KEY` acak, dan kredensial DB khusus billing.
3. Build & jalankan `billing-api/docker-compose.staging.yml`, jalankan `php artisan migrate --force` hanya pada database `wptech_billing_staging`.
4. Tambahkan rute proxy `/api/billing` di NPM setelah verifikasi healthcheck internal.

## 5. Rencana Rollback

1. Hapus/nonaktifkan rute `/api/billing` di NPM (portal Express + React operasional tetap berjalan normal).
2. Hentikan container `wptech-billing-staging` dan `wptech-billing-worker-staging` tanpa menghapus volume `wptech_billing_staging_pdfs` maupun database `wptech_billing_staging`.
3. Jika perlu rollback skema pada database baru, gunakan `php artisan migrate:rollback` di `wptech_billing_staging` (tidak pernah menyentuh `wptech_portal_staging` atau `portal.json`).
