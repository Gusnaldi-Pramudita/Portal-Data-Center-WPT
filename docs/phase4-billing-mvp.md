# WPTech Phase 4 — Billing MVP & Integrasi Portal

Dokumen ini merangkum implementasi Phase 4 Billing MVP (Laravel Billing API + Oracle MySQL 8.4 + Express Internal Bridge + React Admin UI) yang mempertahankan keamanan jaringan internal dan kompatibilitas penuh dengan Express + MariaDB lama.

## 1. Arsitektur Integrasi

1. **Frontend React (`/admin/billing`)** hanya memanggil endpoint internal Express (`/api/internal/billing/*`) menggunakan cookie sesi portal + CSRF token yang sudah ada.
2. **Backend Express** bertindak sebagai lapisan integrasi aman:
   - Memastikan sesi terautentikasi (`requireAuth`, `requireInternal`, dan `requireRole('admin')` untuk mutasi).
   - Menandatangani header aktor (`X-WPT-Actor-Id`, `X-WPT-Actor-Email`, `X-WPT-Actor-Name`, `X-WPT-Actor-Role`, `X-WPT-Actor-Timestamp`, `X-WPT-Signature`) menggunakan HMAC-SHA256 dan `BILLING_INTERNAL_SECRET`.
   - Tidak pernah mengekspos URL internal Laravel atau shared secret ke browser.
3. **Laravel Billing API** tetap internal tanpa port publik, memverifikasi signature HMAC (`AuthenticateBillingBridge`) dengan jendela replay 60 detik, dan menjalankan transaksi keuangan serta penyimpanan PDF privat pada MySQL 8.4 + Nextcloud WebDAV.

## 2. Fitur Billing MVP

- **Manajemen Pelanggan**: daftar, pencarian (`?q=`), pembuatan, dan pembaruan pelanggan billing.
- **Katalog Layanan Data Center**: kategori `colocation`, `dedicated_server`, `cloud_vps`, `bandwidth`, dan `addon` beserta satuan (`unit_label`) dan siklus tagihan.
- **Langganan Pelanggan**: pendaftaran layanan aktif per pelanggan dengan tanggal tagihan berikutnya.
- **Invoice Multi-Item**: nomor invoice unik berbasis `invoice_sequences`, periode tagihan, item layanan, subtotal, `discount_idr`, tarif PPN (`tax_rate_percent`) yang dapat dikonfigurasi, dan total integer IDR.
- **Siklus Status Invoice**: `draft`, `issued`, `partially_paid`, `paid`, `overdue`, dan `void` dengan audit trail pada `audit_logs`.
- **Pembayaran Manual & PDF Privat**: pencatatan pembayaran manual transaksional dan pengunduhan PDF terotorisasi melalui proxy Express.

## 3. Variabel Environment Staging Ubuntu

Tambahkan variabel berikut pada konfigurasi environment staging (di luar Git):

- Pada **Laravel Billing (`billing-api`)**:
  - `BILLING_INTERNAL_SHARED_SECRET` = random hex 64 karakter (samakan dengan Express).
- Pada **Express Backend (`wptech-backend-staging`)**:
  - `BILLING_API_URL=http://wptech-billing-nginx-staging`
  - `BILLING_INTERNAL_SECRET` = nilai yang sama dengan `BILLING_INTERNAL_SHARED_SECRET`.

## 4. Langkah Deployment Aman (Manual oleh Operator)

1. Sinkronkan repository ke server staging Ubuntu.
2. Tambahkan `BILLING_INTERNAL_SHARED_SECRET` ke `.env` Laravel staging dan `BILLING_API_URL` + `BILLING_INTERNAL_SECRET` ke `.env` Express staging.
3. Build dan jalankan ulang container Laravel (`billing-api/docker-compose.staging.yml`), lalu jalankan migrasi non-destruktif `php artisan migrate --force` di dalam container Laravel.
4. Build ulang frontend Vite dan container Express staging (`docker-compose.staging.yml`).
5. Verifikasi akses `/admin/billing` sebagai admin dan pastikan akses tanpa login atau sebagai klien tetap ditolak.

## 5. Rollback

- Kembalikan container ke commit sebelumnya (`7cf53d7`) jika diperlukan; migrasi `2026_12_23_000007_enhance_billing_mvp_columns.php` hanya menambah kolom baru (`category`, `unit_label`, `discount_idr`) tanpa mengubah atau menghapus data yang sudah ada.
- Kosongkan `BILLING_API_URL` dan `BILLING_INTERNAL_SECRET` pada Express untuk menonaktifkan bridge sementara (Express akan mengembalikan HTTP 503 secara fail-closed tanpa mengganggu modul portal lainnya).
