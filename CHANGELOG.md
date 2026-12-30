# Update Terbaru — WPT

Ringkasan perubahan terbaru pada aplikasi dan stack WPT.

## 1. Portal Frontend — React/Vite

- Penjangkauan bahasa **Indonesia/Inggris (ID/EN)** pada banyak halaman internal dan customer, termasuk `/admin/users`, `/admin/settings/email`, `/admin/billing`, halaman customer, serta dialog dan notifikasi.
- Format tanggal dan angka disesuaikan dengan bahasa (`id-ID` dan `en-GB`).
- Tema **gelap/terang** tetap tersedia dengan tombol toggle.
- Halaman billing internal memakai data pelanggan, paket, langganan, dan invoice; alat buat invoice, catat pembayaran, dan unduh PDF tersedia.
- Validasi build: 17 rute utama dalam mode Inggris bersih dari teks Indonesia, tanpa overflow horizontal.

## 2. Backend Express

- Bridge billing ke Laravel melalui `/api/internal/billing/*` dengan shared secret.
- Koneksi billing dikonfigurasi lewat `BILLING_API_URL` dan `BILLING_INTERNAL_SECRET`; bila bridge tidak tersedia, modul lain tetap berjalan dan kegagalan billing berjalan fail-closed.
- Perubahan route/middleware/proxy sudah ikut dicommit.

## 3. Billing API — Laravel

- Billing API berjalan terpisah di `127.0.0.1:8001` sebagai service `wptech-billing.service`.
- Menggunakan PHP 8.4, Laravel 13, SQLite, migrasi, dan seeder data demo.
- Data demo: 3 pelanggan, 3 langganan, 2 invoice (1 lunas, 1 jatuh tempo), dan 1 pembayaran.
- Endpoint ringkasan, pelanggan, paket, langganan, invoice, dan PDF tersedia.
- PDF invoice dibuat saat invoice diterbitkan/diubah status dan tersedia unduh ulang bila belum ada.

## 4. PDF Invoice

- Kop WPT dari `LH.docx`: logo di bagian atas, blok alamat/head office & branch bandung di bagian bawah halaman.
- Teks invoice dalam bahasa Inggris: Billed To, Issue Date, Due Date, Service Description, Unit Price, VAT, Invoice Total, Paid, Balance Due, dan Payment Instructions.
- Nama bulan dan info bank juga diterjemahkan.
- PDF tetap satu halaman A4, memuat logo + kop, dan siap dicetak.
- Ekstensi GD PHP 8.4 dipasang agar gambar pada PDF bisa di-embed.

## 5. Deploy dan Verifikasi

- `wptech-portal.service` aktif di port 3000.
- `wptech-billing.service` aktif di `127.0.0.1:8001`.
- Build frontend berhasil; PDF invoice dan alur catat pembayaran diuji.
- Perubahan ini dikommit dan di-push ke branch `main` (`04a2d5c`).

## 6. Perbaikan Tema (terbaru)

- Dark mode kini memakai token surface untuk kartu ringkasan, filter, detail settings, permission summary, dan serah terima legacy yang sebelumnya tetap terang.
- Link, tombol unduh, badge biru, dan permission summary di dark mode diberi warna kontras yang lebih terang.
- Toast, scrollbar/native controls, dan `color-scheme` sudah menyesuaikan dark mode.
- Verifikasi: rute admin/customer dan modal tidak lagi menemukan latar terang atau kontras rendah di mode gelap (desktop).

## 7. Menu Billing/Invoice Dinonaktifkan (terbaru)

- Flag `BILLING_ENABLED` di `src/config.js` diset `false`.
- Menu admin **Billing Laravel**, **Invoice**, section **KEUANGAN & AKSES**, quick action, ringkasan billing, dan notifikasi invoice di dashboard admin tidak ditampilkan.
- Menu customer **Invoice & tagihan**, quick invoice, statistik invoice, dan panel invoice terakhir tidak ditampilkan.
- Akses langsung `/admin/billing`, `/admin/invoices`, dan `/portal/billing` diarahkan ke `/admin` atau `/portal`.
- Flag dapat diubah ke `true` bila menu/halaman billing/invoice perlu diaktifkan kembali.

## Catatan

- Kredensial dan file `.env` tidak disertakan dalam commit.
- Data demo dapat dihapus/diganti sebelum digunakan di lingkungan produksi.
- Template PDF masih bisa disesuaikan lagi bila perlu kop, warna, atau bahasa berbeda.