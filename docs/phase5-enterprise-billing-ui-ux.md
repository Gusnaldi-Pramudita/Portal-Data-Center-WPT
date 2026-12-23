# WPTech Phase 5.5 — Enterprise Billing, Invoice & Payment UI/UX

Tanggal: 2026-12-23
Baseline Commit: `93fb719`
Scope: `frontend/src/pages/internal/BillingMvpPage.jsx`, `frontend/src/pages/internal/InvoicesPage.jsx`, `frontend/src/pages/customer/BillingPage.jsx`, `frontend/src/components/ui/index.jsx`, `frontend/src/assets/styles.css`

## 1. Inventarisasi Rute & Fitur Billing

| Rute | Halaman | Backend API | Hak Akses |
|---|---|---|---|
| `/admin/billing` | `BillingMvpPage` | `/api/internal/billing/*` (Express HMAC Proxy -> Laravel Billing API) | `admin` |
| `/admin/invoices` | `InvoicesPage` | `/api/internal/invoices` (Express `portal.json`) | `admin` |
| `/portal/billing` | `BillingPage` | `/api/customer/invoices` (Express terisolasi per `customerId`) | `client` dengan izin `invoices` |

## 2. Layar yang Dimodernisasi & Peningkatan UX

1. **`BillingMvpPage.jsx` (`/admin/billing`)**:
   - **Label Status Indonesia**: Memetakan `draft -> Draf`, `issued -> Diterbitkan`, `partially_paid -> Sebagian`, `paid -> Lunas`, `overdue -> Jatuh Tempo`, `void -> Dibatalkan` pada `StatusBadge` (termasuk tone `badge-slate`).
   - **Distribusi Status & Tab Paket Layanan**: Menambahkan bar distribusi status dari `summary.invoice_counts` yang interaktif untuk memfilter tabel invoice, opsi pengurutan (`Terbaru`, `Jatuh tempo terdekat`, `Nominal tertinggi`), serta tab ke-4 **Paket Layanan** (`ServicePlan`).
   - **Keselamatan Finansial**: Menambahkan `ConfirmDialog` sebelum pembatalan (`Void`) dan sebelum pencatatan pembayaran manual, kotak ringkasan finansial terstruktur (Subtotal, Diskon, PPN, Sudah Dibayar, Sisa Tagihan), pencegahan double-submit (`busyAction`), dan `ErrorState` dengan tombol coba lagi saat bridge Laravel tidak aktif (`503`).
2. **`InvoicesPage.jsx` (`/admin/invoices`)**:
   - Menambahkan 3 KPI ringkas (Total Invoice, Belum Dibayar dalam IDR, Total Lunas dalam IDR), `SearchBox`, filter status, serta `ConfirmDialog` sebelum mengubah status pembayaran invoice portal.
3. **`BillingPage.jsx` (`/portal/billing`)**:
   - Menambahkan 3 KPI (Tagihan Terbuka, Total Terbayar, Total Invoice), filter status tersegmentasi (`Semua`, `Belum dibayar`, `Lunas`), `SearchBox`, modal **Detail Invoice** untuk meninjau tanggal terbit, jatuh tempo, deskripsi layanan, total tagihan, serta tautan unduh PDF resmi yang terisolasi per pelanggan.

## 3. Batasan Sumber Data & Ketergantungan Backend

- Portal customer (`/portal/billing`) saat ini terhubung ke endpoint Express `/api/customer/invoices` (bukan Laravel Billing API langsung), sehingga fitur riwayat cicilan parsial atau itemisasi multi-baris Laravel belum tersedia di sisi customer sampai bridge customer `/api/customer/billing/*` ditambahkan pada fase backend berikutnya.
- Nilai pratinjau total saat pembuatan invoice di frontend bersifat informatif; perhitungan otoritatif tetap dilakukan oleh Laravel Billing API di backend.

## 4. Rekomendasi Fase Berikutnya

- Modernisasi modul **Monitoring, Tiket Smart Hands, Persetujuan & Kedatangan DC** (`/admin/tickets`, `/admin/approvals`, `/admin/arrivals`, `/admin/activity`, dan halaman customer terkait).
