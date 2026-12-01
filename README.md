# WPT Data Center Portal

Portal Data Center PT Widjaja Piranti Teknologi dengan dua area terpisah: **Portal Internal** untuk staf WPT dan **Portal Customer** untuk pelanggan colocation.

## Menjalankan secara lokal

Prasyarat: Node.js 24 LTS atau lebih baru.

```powershell
npm install
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm run dev
```

Vite berjalan di `http://localhost:5173`, backend API di `http://localhost:3000`. Buka alamat Vite untuk bekerja dengan aplikasi. `npm run build` membuat frontend produksi; `npm start` membangun frontend lalu menyajikannya melalui backend.

### Akun demo

| Area | Role | Email | Kata sandi |
| --- | --- | --- | --- |
| Internal | Administrator | `admin@wpt.local` | `WptDemo2026!` |
| Customer | Pelanggan | `klien@wpt.local` | `WptDemo2026!` |

Akun demo hanya tersedia saat data baru dibuat di lingkungan non-produksi. Sebelum memasukkan data nyata, ganti/hapus akun dan data demonstrasi.

## Struktur monorepo

```text
backend/
  src/
    config/          Environment dan konfigurasi runtime
    controllers/     Auth, customer, inventory, ticket, cabinet, approval, invoice
    middleware/      Pembatas Portal Internal dan Customer
    middlewares/     Auth, role, dan validasi JSON
    models/          Store JSON dan migrasi data lokal
    routes/          API auth, internal, customer, serta layanan
    services/        PDF, invoice, dan email SMTP
    server.js        Entry point Express
  package.json
frontend/
  src/
    components/
      ui/            Button, tabel, badge, modal, toast, skeleton
      animations/    Transisi halaman dan micro-interactions
    layouts/         InternalLayout dan CustomerLayout
    pages/
      internal/      Dashboard, inventaris, kabinet, tiket, approval, invoice, audit, user
      customer/      Dashboard, server, Smart Hands, billing
    assets/          Logo WPT dan tema dark industrial
    App.jsx          Route guard dan pemetaan portal
  package.json
  vite.config.js
package.json         Workspace dan perintah monorepo
.env.example
```

## Pemisahan portal dan akses

- **Internal:** `/admin`, `/admin/inventory/wpt`, `/admin/inventory/client`, `/admin/cabinets`, `/admin/tickets`, `/admin/approvals`, `/admin/invoices`, `/admin/activity`, `/admin/users`, dan `/admin/settings/email`. `/admin/inventory` mengarahkan ke inventaris WPT.
- **Customer:** `/portal`, `/portal/servers`, `/portal/inventory`, `/portal/tickets`, dan `/portal/billing`.
- Halaman publik pemeliharaan tersedia di `/maintenance`; halaman ini tidak memerlukan login dan tidak menampilkan perkiraan waktu pemulihan.
- API internal berada di `/api/internal/*`; API pelanggan di `/api/customer/*`. Middleware server menolak akses lintas portal—pembatasan tidak hanya mengandalkan tampilan frontend.
- Semua akun tim WPT menggunakan role **Admin WPT**. Tidak ada role Teknisi terpisah; pengaturan akun, operasional, approval, dan konfigurasi portal berada di sisi internal WPT.
- Inventaris internal dipisah berdasarkan kepemilikan: aset tanpa akun customer terhubung masuk ke **Inventaris WPT**, sedangkan aset customer terhubung ke akun utama pemilik dan tampil di **Inventaris Customer**. Penyaringan dilakukan pada endpoint internal, bukan hanya di tampilan.
- Di halaman Pengguna & Akses, Admin WPT dapat mengatur izin tiap customer: melihat server dan riwayat Smart Hands, membuat request Smart Hands, meminta pergerakan barang, melihat invoice, mengajukan kunjungan, serta mengelola akun staff perusahaan. Izin diterapkan pada navigasi serta API; dashboard hanya mengirim ringkasan fitur yang diizinkan.
- Izin **Inventaris & request barang** membuka `/portal/inventory`. Customer mengajukan barang masuk maupun keluar; permintaan masuk ke antrean **Admin WPT → Persetujuan**. Server baru terdaftar sebagai colocation aktif setelah disetujui; barang keluar baru dihapus dari daftar aktif setelah disetujui. Riwayat mencatat ID aset/approval, serial number, pemohon, PIC, waktu request/rencana, reviewer, dan status. Permintaan keluar ganda dan serial aktif duplikat ditolak.
- Calon customer dapat mendaftar sendiri melalui `/register` memakai email kantor atau Gmail. Pendaftaran berstatus **Menunggu persetujuan** dan seluruh izin dinonaktifkan sampai Admin WPT meninjau permohonan di **Admin WPT → Pengguna & Akses**, memilih izin, lalu menyetujui atau menolak. Akun yang menunggu/ditolak tidak dapat login atau dipilih sebagai pemilik aset dan invoice. Pendaftar yang ditolak dapat mengirim ulang permohonan dengan email yang sama.
- Customer admin dengan izin **Kelola akun staff** dapat membuat akun staff perusahaan dari `/portal/staff`, mereset kata sandi, dan memilih izin tiap staff. Staff berbagi data perusahaan yang sama, tetapi hanya menerima irisan izin dari akun utama; mereka tidak dapat membuat akun lain atau mengelola izin akun utama.
- Customer dapat mengajukan kunjungan Data Center dari `/portal/arrivals` dengan nama pengunjung, perusahaan, email/telepon, jadwal WIB, jumlah/nama pengunjung, lokasi, tujuan, dan kebutuhan/peralatan. Admin WPT meninjau dari `/admin/arrivals`; status kunjungan adalah Menunggu, Disetujui/Ditolak, lalu Selesai. Portal tidak meminta nomor identitas pemerintah; pemeriksaan identitas dilakukan petugas saat kedatangan.
- Akun data lama dengan role `technician` otomatis dimigrasikan menjadi `admin` saat backend dimulai.
- Pergerakan barang keluar membuat permintaan approval. Aset baru dikeluarkan setelah administrator menyetujui permintaan.

## Tagihan, PDF, dan email

Administrator menerbitkan invoice dengan nominal dan tanggal jatuh tempo; PDF invoice dibuat saat penerbitan dan dapat diunduh pemilik invoice maupun tim internal. Mengatur SMTP mengirim salinan invoice melalui email. Laporan PDF pergerakan perangkat dan tiket Smart Hands selesai tetap tersedia di layanan.

Dengan SMTP aktif, email customer memakai mailbox WPT untuk aktivitas yang terkait dengan customer tersebut: pendaftaran dan keputusan akun, permintaan/keputusan pergerakan aset (termasuk laporan PDF setelah disetujui), pembuatan dan perubahan status Smart Hands (termasuk laporan PDF saat selesai), permintaan/keputusan kedatangan, penerbitan dan perubahan status invoice (dengan PDF invoice), serta perubahan status/izin akun customer dan staff. Email staff juga memberi tahu customer admin dan staff terkait; kata sandi tidak dicantumkan. Data operasional customer lain dan aktivitas internal seperti login Admin WPT tidak dikirim ke customer. Jika SMTP gagal atau belum dikonfigurasi, perubahan tetap tersimpan dan API/UI memberi status pengiriman email.

Di **Admin WPT → Konfigurasi email**, simpan autentikasi Microsoft 365 / Outlook untuk mailbox `cs@wptech.co.id`, lalu kirim email uji. SMTP menggunakan `smtp.office365.com`, port `587`, dan STARTTLS. Kredensial yang disimpan melalui portal dienkripsi di server menggunakan `SESSION_SECRET`; gunakan secret acak minimal 32 karakter di produksi dan pertahankan nilainya agar konfigurasi tetap dapat dibuka.

Pilih OAuth 2.0 (disarankan) dan masukkan client ID, client secret, refresh token dengan delegated permission `SMTP.Send`, serta token endpoint tenant Microsoft Entra. Autentikasi kata sandi/app password tersedia hanya bila SMTP AUTH diizinkan tenant. Pengirim invoice, laporan barang, dan penyelesaian Smart Hands adalah `cs@wptech.co.id`; alamat penerima mengikuti customer terkait. Tanpa SMTP, invoice tetap tersimpan dan PDF tetap dapat diunduh. Invoice dan laporan operasional memakai kop WPT, logo, tabel rincian, stempel elektronik otomatis (bukan tanda tangan basah), dan footer dokumen.

## Environment dan penyimpanan

`DATA_FILE` dan `REPORTS_DIR` menunjuk penyimpanan lokal. Data lama di `data/portal.json` dipertahankan dan dimigrasikan untuk koleksi server/invoice/approval baru. Kredensial disimpan dengan scrypt; session memakai cookie `HttpOnly`, `SameSite=Strict`, dan `Secure` pada produksi. Development memakai session store in-memory; production memakai MariaDB melalui konfigurasi `SESSION_DB_*`.

Untuk produksi, siapkan `SESSION_SECRET` acak minimal 32 karakter; pada data baru, sediakan `ADMIN_EMAIL` dan `ADMIN_PASSWORD` minimal 8 karakter. Kata sandi akun yang dibuat Admin WPT juga minimal 8 karakter. Data bisnis JSON memerlukan satu instance aplikasi dan volume persisten; login limiter juga bersifat lokal per proses. Konfigurasikan HTTPS, backup terjadwal, pemantauan, dan prosedur restore sebelum penggunaan operasional. Lihat [dokumen kesiapan operasional](./docs/production-readiness.md).

## Endpoint utama

- `POST /api/auth/login`, `POST /api/auth/register`, `POST /api/auth/logout`, `GET /api/auth/me`
- Internal: `GET /api/internal/dashboard|inventory|cabinets|tickets|approvals|invoices|activity`
- Internal: `POST /api/internal/inventory|cabinets|tickets|approvals|invoices`, `PATCH /api/internal/approvals/:id`, `PATCH /api/internal/invoices/:id`
- User management: `GET /api/internal/users`, `POST /api/internal/users`, `PATCH /api/internal/users/:id` (admin only)
- Email: `GET|PUT /api/internal/settings/email`, `POST /api/internal/settings/email/test` (admin only)
- Customer: `GET /api/customer/dashboard|servers|tickets|invoices`, `POST /api/customer/tickets`
- Inventaris customer: `GET|POST /api/customer/inventory` (izin `requestInventory`, customer-owned)
- Customer staff: `GET|POST /api/customer/staff`, `PATCH /api/customer/staff/:id`
- Kedatangan: `GET|POST /api/customer/arrivals`, `GET /api/internal/arrivals`, `PATCH /api/internal/arrivals/:id`
- Invoice PDF: `/api/internal/invoices/:id/pdf` dan `/api/customer/invoices/:id/pdf`
