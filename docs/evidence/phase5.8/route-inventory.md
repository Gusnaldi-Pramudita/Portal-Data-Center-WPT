# Phase 5.8 Full Route Inventory

| Rute | Komponen | Portal | Role / Izin | API Utama | Status QA |
|---|---|---|---|---|---|
| `/` | `LoginPage` | Publik | Publik | `/api/auth/login`, `/api/auth/me` | PASS (Phase 5.3) |
| `/register` | `RegisterPage` | Publik | Publik | `/api/auth/register` | PASS (Express tests) |
| `/admin` | `InternalDashboard` | Internal | `admin` | `/api/internal/dashboard` (+ optional billing/approvals/cabinets/arrivals/invoices) | PASS (Phase 5.3, 5.8) |
| `/admin/inventory` | Redirect -> `/admin/inventory/wpt` | Internal | `admin` | — | PASS (Phase 5.8) |
| `/admin/inventory/:owner` | `InventoryPage` | Internal | `admin` | `/api/internal/inventory`, `/api/internal/customers` | PASS (Phase 5.8) |
| `/admin/cabinets` | `CabinetsPage` | Internal | `admin` | `/api/internal/cabinets` | PASS (Phase 5.4, 5.8) |
| `/admin/tickets` | `InternalTickets` | Internal | `admin` | `/api/internal/tickets`, `/api/internal/users` | PASS (Phase 5.6, 5.8) |
| `/admin/approvals` | `ApprovalsPage` | Internal | `admin` | `/api/internal/approvals` | PASS (Phase 5.6) |
| `/admin/arrivals` | `ArrivalsPage` | Internal | `admin` | `/api/internal/arrivals` | PASS (Phase 5.6) |
| `/admin/billing` | `BillingMvpPage` | Internal | `admin` | `/api/internal/billing/*` | PASS (fallback `503` saat Laravel offline; Phase 5.5, 5.8) |
| `/admin/invoices` | `InvoicesPage` | Internal | `admin` | `/api/internal/invoices`, `/api/internal/customers` | PASS (Phase 5.5) |
| `/admin/activity` | `ActivityPage` | Internal | `admin` | `/api/internal/activity` | PASS (Phase 5.6) |
| `/admin/users` | `UsersPage` | Internal | `admin` | `/api/internal/users` | PASS (Phase 5.4) |
| `/admin/settings/email` | `EmailSettingsPage` | Internal | `admin` | `/api/internal/settings/email` | PASS (Phase 5.7, 5.8) |
| `/admin/profile` | `AccountProfilePage` | Internal | `admin` | `/api/auth/me`, `/api/auth/logout` | PASS (Phase 5.7, 5.8) |
| `/portal` | `CustomerDashboard` | Customer | `client` | `/api/customer/dashboard` | PASS (Phase 5.3) |
| `/portal/servers` | `ServersPage` | Customer | `client` (`servers`) | `/api/customer/servers` | PASS (Phase 5.4, 5.6) |
| `/portal/inventory` | `CustomerInventoryPage` | Customer | `client` (`requestInventory`) | `/api/customer/inventory` | PASS (Phase 5.8) |
| `/portal/tickets` | `CustomerTickets` | Customer | `client` (`tickets`/`requestSmartHands`) | `/api/customer/tickets` | PASS (Phase 5.6) |
| `/portal/billing` | `BillingPage` | Customer | `client` (`invoices`) | `/api/customer/invoices` | PASS (Phase 5.5) |
| `/portal/arrivals` | `CustomerArrivalsPage` | Customer | `client` (`arrivalRequests`) | `/api/customer/arrivals` | PASS (Phase 5.6) |
| `/portal/staff` | `CustomerStaffPage` | Customer | `client` (`manageStaff`) | `/api/customer/staff` | PASS (Phase 5.4) |
| `/portal/profile` | `AccountProfilePage` | Customer | `client` | `/api/auth/me`, `/api/auth/logout` | PASS (Phase 5.7) |
