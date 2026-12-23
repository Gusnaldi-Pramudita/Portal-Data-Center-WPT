# WPTech Phase 5 — Enterprise UI/UX Audit

Tanggal Audit: 2026-12-23
Baseline Commit: `b901ff9`
Scope: `frontend/src/` (React + Vite)

## 1. Inventarisasi Rute & Halaman

| Area | Path | Komponen | Akses / Role |
|---|---|---|---|
| Publik | `/` | `LoginPage` | Publik (redirect ke `/admin` atau `/portal` jika login) |
| Publik | `/register` | `RegisterPage` | Publik |
| Internal | `/admin` | `InternalDashboard` | `admin` |
| Internal | `/admin/inventory` | `InventoryPage` | `admin` |
| Internal | `/admin/cabinets` | `CabinetsPage` | `admin` |
| Internal | `/admin/tickets` | `InternalTickets` | `admin` |
| Internal | `/admin/approvals` | `ApprovalsPage` | `admin` |
| Internal | `/admin/arrivals` | `ArrivalsPage` | `admin` |
| Internal | `/admin/billing` | `BillingMvpPage` | `admin` |
| Internal | `/admin/invoices` | `InvoicesPage` | `admin` |
| Internal | `/admin/activity` | `ActivityPage` | `admin` |
| Internal | `/admin/users` | `UsersPage` | `admin` (`adminOnly`) |
| Internal | `/admin/settings/email` | `EmailSettingsPage` | `admin` (`adminOnly`) |
| Customer | `/portal` | `CustomerDashboard` | `client` |
| Customer | `/portal/servers` | `ServersPage` | `client` (`servers`) |
| Customer | `/portal/inventory` | `CustomerInventoryPage` | `client` (`requestInventory`) |
| Customer | `/portal/tickets` | `CustomerTickets` | `client` (`tickets` / `requestSmartHands`) |
| Customer | `/portal/billing` | `BillingPage` | `client` (`invoices`) |
| Customer | `/portal/arrivals` | `CustomerArrivalsPage` | `client` (`arrivalRequests`) |
| Customer | `/portal/staff` | `CustomerStaffPage` | `client` (`manageStaff`) |

## 2. Temuan Audit Aktual (Berdasarkan Kode Sumber)

| ID | Area | Temuan Aktual | Dampak | Prioritas |
|---|---|---|---|---|
| UX-01 | Mobile Navigation (`styles.css`, `PortalLayout.jsx`) | Pada viewport `<= 760px`, `.sidebar` berubah menjadi `position: static; width: 100%` dan menumpuk seluruh menu navigasi di atas konten utama. Ikon `menu` dan `close` sudah ada di `ui/index.jsx` tetapi belum digunakan. | Pengguna mobile harus menggulir seluruh sidebar sebelum melihat konten. | P0 (Kritis) |
| UX-02 | Topbar & Breadcrumbs (`PortalLayout.jsx`) | Topbar hanya menampilkan teks statis `WPT Data Center / Portal Internal` atau `Portal Customer` tanpa judul halaman kontekstual maupun tautan breadcrumb. | Orientasi pengguna pada sub-halaman berkurang. | P1 (Tinggi) |
| UX-03 | Typography & Kontras (`styles.css`) | Banyak elemen utama memakai `font-size: 8px` hingga `11px` (`th`, `td`, `.nav-link`, `.topbar`, `.button`, `.search-box input`). Warna teks sekunder (`#9aa5b0`, `#909ca9`, `#8492a2`) pada latar putih memiliki rasio kontras di bawah standar WCAG AA (4.5:1). | Sulit dibaca di layar resolusi tinggi dan gagal standar aksesibilitas WCAG AA. | P0 (Kritis) |
| UX-04 | Billing MVP Grid & Inline Styles (`BillingMvpPage.jsx`) | `BillingMvpPage.jsx` memakai `className="stat-grid"` (seharusnya `.stats-grid`), ikon `"check"` yang belum didefinisikan di `iconPaths`, serta inline `gridTemplateColumns` 5 kolom pada form item invoice yang berisiko overflow di mobile 390px. | KPI cards tidak tersusun grid 4 kolom dan modal form berisiko terpotong di layar sempit. | P0 (Kritis) |
| UX-05 | Tombol Keluar Topbar (`styles.css`) | `.logout-button` memakai latar gelap `#131d27` di dalam topbar terang `#f8faf9`, sehingga tidak konsisten secara visual. Pada mobile `<760px`, `.logout-button` dipaksa `width: 34px` sehingga label teks terpotong. | Inkonsistensi visual dan risiko overflow teks tombol di mobile. | P1 (Tinggi) |
| UX-06 | Arsitektur Design Token (`styles.css`) | Dari 1.294 baris CSS, hanya terdapat 12 variabel di `:root`; sisanya menggunakan hex warna, radius, shadow, dan spasi hardcoded. | Sulit menjaga konsistensi lintas modul saat penambahan fitur baru. | P1 (Tinggi) |
| UX-07 | Komponen Bersama (`ui/index.jsx`) | Belum tersedia komponen standar `Breadcrumbs`, `ConfirmDialog`, `EmptyState`, dan `ErrorState` yang konsisten. | Penanganan error dan empty state masih bervariasi antar halaman. | P2 (Sedang) |

## 3. Risiko & Batasan

- Perubahan CSS dan layout harus mempertahankan kompatibilitas penuh dengan halaman publik (`LoginPage`, `RegisterPage`, `MaintenancePage`) dan tidak boleh memutus rute React Router maupun izin akses berbasis peran.
- Tidak ada perubahan pada API Express, Laravel Billing, MySQL, MariaDB, Zabbix, maupun konfigurasi backup.
