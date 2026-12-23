# WPTech Phase 5.7 — Enterprise Settings, User Management, Roles, Permissions & Profile UI/UX

Tanggal: 2026-12-23
Baseline Commit: `b9df16f`
Scope: `AccountProfilePage.jsx`, `EmailSettingsPage.jsx`, `PortalLayout.jsx`, `App.jsx`, `styles.css`, `tests/settingsAndRbac.test.js`

## 1. Audit Rute & Kemampuan Eksisting

| Rute | Halaman | API Backend | Kemampuan Aktual |
|---|---|---|---|
| `/admin/settings/email` | `EmailSettingsPage` | `GET/PUT /api/internal/settings/email`, `POST /api/internal/settings/email/test` | Pengaturan SMTP/OAuth2 Microsoft 365 + pengiriman email uji (`admin` only) |
| `/admin/users` | `UsersPage` | `GET/POST/PATCH /api/internal/users` | Direktori pengguna, approval customer baru, edit izin 7 modul (`admin` only) |
| `/admin/profile` | `AccountProfilePage` | `GET /api/auth/me`, `POST /api/auth/logout` | Ringkasan identitas read-only, peran, hak akses, dan kontrol logout sesi |
| `/portal/staff` | `CustomerStaffPage` | `GET/POST/PATCH /api/customer/staff` | Manajemen akun staff perusahaan dengan izin terbatas (`manageStaff`) |
| `/portal/profile` | `AccountProfilePage` | `GET /api/auth/me`, `POST /api/auth/logout` | Ringkasan identitas read-only, daftar 7 modul izin aktif, dan kontrol logout sesi |

## 2. Batasan Backend yang Terkonfirmasi

- `backend/src/routes/authRoutes.js` hanya menyediakan `GET /api/auth/me`, `GET /api/auth/csrf`, `POST /api/auth/login`, `POST /api/auth/register`, `POST /api/auth/logout`, serta endpoint admin `/users`.
- Belum terdapat endpoint self-service ubah profil atau ubah kata sandi pengguna (`/api/auth/profile` atau `/api/auth/password`), maupun endpoint pembuatan/penghapusan custom role RBAC. Oleh karena itu, halaman `AccountProfilePage` menyajikan informasi identitas secara read-only dan mengarahkan perubahan akun ke Admin WPT (`/admin/users`) atau Customer Admin (`/portal/staff`) tanpa membuat kontrol fiktif.

## 3. Peningkatan UI/UX & Keamanan Form

- **Profil & Keamanan Akun (`AccountProfilePage.jsx`)**:
  - Terintegrasi dengan sidebar footer link (`.profile-button`) dan menu navigasi `/admin/profile` serta `/portal/profile`.
  - Menampilkan kartu peran, jumlah modul aktif, status sesi cookie terenkripsi, daftar izin modul pada portal customer, dan `ConfirmDialog` sebelum mengakhiri sesi (`Keluar dari sesi`).
- **Konfigurasi Email (`EmailSettingsPage.jsx`)**:
  - Menambahkan indikator perubahan belum disimpan (`hasUnsavedChanges`), tombol `Batalkan perubahan`, toggle `Tampilkan input` / `Sembunyikan input` untuk field rahasia yang diketik operator (tanpa pernah menampilkan ulang rahasia tersimpan di server), `ConfirmDialog` sebelum menyimpan konfigurasi, serta `ErrorState` dengan tombol coba lagi.
- **Keterisolasian & Aksesibilitas**:
  - Customer tidak pernah melihat tautan `Konfigurasi email` maupun `Pengguna & akses`.
  - Seluruh layout responsif pada `1440px`, `768px`, dan `390px` dengan `0` overflow horizontal.

## 4. Ringkasan Bukti Pengujian

Lihat indeks lengkap pada `docs/evidence/phase5.7/test-summary.md`.
