# WPTech Phase 5.6 — Enterprise Monitoring, Infrastructure & Operations UI/UX

Tanggal: 2026-12-23
Baseline Commit: `df015cc`
Scope: Standar Status Operasional (`operationalStatus.js`), `ui/index.jsx`, dan layar operasional internal & customer.

## 1. Inventarisasi Rute & Sumber Data Nyata

| Rute | Halaman | API Backend | Sumber Status |
|---|---|---|---|
| `/admin/tickets` | `internal/TicketsPage` | `/api/internal/tickets` | Incident/Ticket workflow (`Menunggu`, `Dalam proses`, `Selesai`) |
| `/admin/approvals` | `internal/ApprovalsPage` | `/api/internal/approvals` | Approval workflow (`Menunggu`, `Disetujui`, `Ditolak`) |
| `/admin/arrivals` | `internal/ArrivalsPage` | `/api/internal/arrivals` | Kunjungan DC (`Menunggu`, `Disetujui`, `Ditolak`, `Selesai`) |
| `/admin/activity` | `internal/ActivityPage` | `/api/internal/activity` | Audit trail portal |
| `/portal/tickets` | `customer/TicketsPage` | `/api/customer/tickets` | Ticket customer terisolasi |
| `/portal/arrivals` | `customer/ArrivalsPage` | `/api/customer/arrivals` | Kunjungan DC customer terisolasi |
| `/portal/servers` | `customer/ServersPage` | `/api/customer/servers` | Status layanan bisnis (`Aktif`) + status telemetry (`Tidak Diketahui` saat belum ada telemetry) |

## 2. Standar Status Operasional & Pemisahan Siklus Insiden

Diimplementasikan pada `frontend/src/utils/operationalStatus.js` dan `frontend/src/components/ui/index.jsx`:
- **Status Kesehatan Infrastruktur (`OperationalStatusBadge` / `formatOperationalStatus`)**:
  - `healthy`/`normal`/`online` -> `Normal` (hijau, `checkCircle`)
  - `warning` -> `Peringatan` (amber, `alertTriangle`)
  - `degraded` -> `Performa Menurun` (amber, `activity`)
  - `critical` -> `Kritis` (merah, `alertOctagon`)
  - `offline`/`down`/`unreachable` -> `Tidak Terhubung` (merah, `xCircle`)
  - `maintenance` -> `Pemeliharaan` (biru, `wrench`)
  - `unknown`/`null`/`undefined`/status bisnis (`active`, `Aktif`, `pending`, `disabled`) -> `Tidak Diketahui` (netral abu-abu, `helpCircle`). `Unknown` tidak pernah berubah diam-diam menjadi `Normal`.
- **Status Insiden & Workflow (`IncidentStatusBadge` / `formatIncidentStatus`)**:
  - Terpisah sepenuhnya dari kesehatan infrastruktur (`Menunggu`, `Terbuka`, `Diakui`, `Dalam Penanganan`, `Dalam proses`, `Selesai`, `Disetujui`, `Ditolak`).
- **Format Waktu WIB (`formatWibTimestamp`)**:
  - Mengonversi timestamp UTC/ISO ke `Asia/Jakarta` dan menambahkan akhiran `WIB` (`23 Des 2026, 14.35 WIB`), atau `—` jika tidak tersedia.

## 3. Batasan Sumber Data Backend

- Portal Express saat ini belum memiliki endpoint API telemetry Zabbix (CPU, RAM, disk, network throughput, atau host health real-time dari Zabbix Server). Sesuai aturan ketat akurasi data, layar `ServersPage` menampilkan `Tidak Diketahui · Data monitoring belum tersedia` apabila field telemetry tidak disediakan oleh backend, tanpa membuat metrik atau grafik palsu.
- Konfigurasi Zabbix Server/Agent tidak diubah pada fase ini.

## 4. Hasil Pengujian Otomatis & Rekomendasi Fase Berikutnya

- **Unit Test Formatter Status Operasional**: `node --test tests/operationalStatus.test.js` (6/6 lulus).
- **Rekomendasi Phase 5.7**: Modernisasi halaman **Pengaturan Email, Profil, Peran & Administrasi** (`/admin/settings/email`, profil pengguna, dan kontrol akses lanjutan).
