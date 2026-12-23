# Phase 5.8 Defect Register

| ID | Prioritas | Modul | Temuan | Status | Resolusi |
|---|---|---|---|---|---|
| DEF-58-01 | P2 (Medium) | `internal/InventoryPage.jsx` | Masih memakai `<div className="notice notice-error">` dan `<div className="notice notice-info">` mentah tanpa tombol coba lagi. | FIXED | Diganti ke komponen standar `ErrorState` (`onRetry={reload}`) dan `InlineNotice`, lalu diverifikasi ulang via `vite build` dan browser QA. |
| DEF-58-02 | P2 (Medium) | `customer/InventoryPage.jsx` | Masih memakai `<div className="notice notice-error">` dan `<div className="notice notice-info">` mentah tanpa tombol coba lagi. | FIXED | Diganti ke komponen standar `ErrorState` (`onRetry={reload}`) dan `InlineNotice`, lalu diverifikasi ulang via `vite build` dan browser QA. |
| DEF-58-03 | Info / Gate | `BillingMvpPage.jsx` + `DashboardPage.jsx` | Endpoint `/api/internal/billing/*` mengembalikan `503` pada dev lokal Windows karena Laravel Billing API tidak dijalankan bersamaan. | EXPECTED (GATE STAGING) | UI menangani `503` secara aman (`ErrorState` + fallback). Wajib diverifikasi saat deployment staging Ubuntu bersama container Laravel + MySQL 8.4. |
