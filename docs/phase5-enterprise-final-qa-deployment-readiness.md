# WPTech Phase 5.8 — Enterprise Portal Final QA & Deployment Readiness

Tanggal: 2026-12-23
Baseline Commit: `007e931fa6d3580c11d7a0931ae0dac3cc128838`

## 1. Keputusan Kesiapan Rilis

**STATUS: CONDITIONALLY READY (Siap secara Lokal untuk UI/UX & Express; Deployment Staging Ubuntu Memerlukan Verifikasi Prasyarat Laravel Bridge & Migrasi)**

Alasan berbasis bukti:
- Seluruh pengujian frontend lokal (`10/10` unit test), `vite build` (`72` modul, `3.82s`, exit `0`), regresi backend Express (`132` lulus, `0` gagal, `1` dilewati khusus symlink Windows, exit `0`), serta verifikasi browser lintas modul (`1440px`, `768px`, `390px`) lulus dengan `0` console error dan `0` page-level horizontal overflow.
- Namun, pada pengujian lokal Windows ini layanan Laravel Billing API tidak dijalankan bersamaan sehingga `/api/internal/billing/*` mengembalikan `503` (ditangani aman oleh UI fallback). Validasi end-to-end antara Express proxy, Laravel Billing API, MySQL 8.4, dan migrasi Laravel harus dilakukan pada tahap deployment staging Ubuntu.

## 2. Matriks QA Lengkap (QA-01 – QA-20)

| ID | Area | Hasil Aktual | Status | Bukti |
|---|---|---|---|---|
| QA-01 | Vite Build | `72` modul, `3.82s`, exit `0` | PASS | `docs/evidence/phase5.8/frontend-build.log` |
| QA-02 | Frontend Unit Tests | `10` total, `10` lulus, `0` gagal, exit `0` | PASS | `docs/evidence/phase5.8/frontend-unit-tests.log` |
| QA-03 | Express Regression | `133` total, `132` lulus, `0` gagal, `1` skipped, exit `0` | PASS | `docs/evidence/phase5.8/express-regression.log` |
| QA-04 | React Router | 22 rute terinventarisasi, redirect & guard aktif | PASS | `docs/evidence/phase5.8/route-inventory.md` |
| QA-05 | Internal Dashboard | KPI nyata, attention bar, rack meters, fallback billing | PASS | Phase 5.3 + 5.8 browser QA |
| QA-06 | Customer Dashboard | KPI terisolasi sesuai izin akun | PASS | Phase 5.3 browser QA |
| QA-07 | Customer Management | Direktori, filter, detail modal, konfirmasi tolak | PASS | Phase 5.4 browser QA |
| QA-08 | Data Center Services | Kabinet, inventaris WPT/customer, server customer | PASS | Phase 5.4 + 5.8 browser QA |
| QA-09 | Billing & Invoice | UI lengkap + fallback aman `503` saat Laravel offline | PASS (Lokal) | Phase 5.5 + 5.8 browser QA |
| QA-10 | Monitoring & Ops | `OperationalStatusBadge`, `IncidentStatusBadge`, waktu `WIB` | PASS | Phase 5.6 + `frontend-unit-tests.log` |
| QA-11 | Settings & Profile | `EmailSettingsPage` + `AccountProfilePage` | PASS | Phase 5.7 + 5.8 browser QA |
| QA-12 | Admin/Customer Isolation | Customer dialihkan ke `/portal` saat buka `/admin/*` | PASS | `docs/evidence/phase5.8/browser-verification.md` |
| QA-13 | Desktop `1440px` | 0 horizontal overflow, 0 console error | PASS | `docs/evidence/phase5.8/browser-verification.md` |
| QA-14 | Tablet `768px` | Drawer aktif, 0 page horizontal overflow | PASS | `docs/evidence/phase5.8/browser-verification.md` |
| QA-15 | Mobile `390px` | Drawer vertikal, 0 page horizontal overflow | PASS | `docs/evidence/phase5.8/browser-verification.md` |
| QA-16 | Accessibility | Fokus keyboard `Tab`, skip-link `#main-content`, label form | PASS (Terbatas) | `docs/evidence/phase5.7/accessibility-results.md` |
| QA-17 | UI Consistency | 2 temuan `notice-error` pada inventaris diperbaiki | PASS | `docs/evidence/phase5.8/defect-register.md` |
| QA-18 | Performance | Bundle JS `756.19 kB` (`167.79 kB` gzip), CSS `87.51 kB` | PASS (Catatan chunk >500 kB) | `docs/evidence/phase5.8/frontend-build.log` |
| QA-19 | Security Presentation | Rahasia SMTP/OAuth & bridge tidak diekspos ke bundle | PASS | `docs/evidence/phase5.7/test-summary.md` |
| QA-20 | Git Integrity | Hanya perubahan frontend & dokumentasi QA | PASS | `git status --short` |

## 3. Rencana Deployment Staging Ubuntu (Dokumen Saja — Belum Dieksekusi)

1. Pastikan commit terbaru sudah di-push oleh operator ke repository remote dan disinkronkan ke `/opt/wptech-staging` pada Ubuntu.
2. Verifikasi file environment staging (di luar Git) memiliki `BILLING_API_URL`, `BILLING_INTERNAL_SECRET`, dan `BILLING_INTERNAL_SHARED_SECRET` yang cocok antara `wptech-backend-staging` dan `billing-api`.
3. Jalankan validasi `docker compose -f docker-compose.staging.yml config -q` serta `billing-api/docker-compose.staging.yml`.
4. Build ulang image frontend/backend (`docker compose -f docker-compose.staging.yml build`) dan container Laravel (`billing-api/docker-compose.staging.yml build`), lalu jalankan migrasi non-destruktif `php artisan migrate --force` pada container Laravel.
5. Jalankan smoke test pasca-deployment: login admin, buka `/admin/billing` untuk memastikan `200 OK` dari bridge Laravel, login customer untuk memastikan isolasi `/portal`, dan pastikan Zabbix serta timer backup tetap berjalan normal.

## 4. Rencana Rollback Aman (Tanpa Operasi Destruktif)

1. **Rollback Frontend/Express**: Kembalikan checkout ke commit stabil sebelumnya (mis. `df015cc` atau `b901ff9`), bangun ulang container aplikasi tanpa menjalankan `docker compose down -v`, dan jangan menghapus volume data atau database.
2. **Isolasi Bridge Darurat**: Kosongkan `BILLING_API_URL` pada environment Express untuk menonaktifkan bridge Billing Laravel secara fail-closed (`503`) tanpa mengganggu modul portal Express atau sesi MariaDB yang aktif.
3. **Database**: Jangan pernah menjalankan `migrate:rollback` atau menghapus tabel/volume MySQL/MariaDB secara otomatis saat rollback UI.
