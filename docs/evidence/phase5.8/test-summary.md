# Phase 5.8 QA Evidence Summary

Tanggal Eksekusi: 2026-12-23T14:49Z (21:49 WIB)

| ID | Pengujian | Hasil Aktual | Status | Lokasi Bukti |
|---|---|---|---|---|
| QA-01 | Vite Production Build | `npm run build` di `frontend/`: 72 modul, 3.82s, CSS 87.51 kB, JS 756.19 kB, exit code `0` | PASS | `docs/evidence/phase5.8/frontend-build.log` |
| QA-02 | Frontend Unit Tests | `node --test tests/operationalStatus.test.js tests/settingsAndRbac.test.js`: 10 total, 10 lulus, 0 gagal, exit code `0` | PASS | `docs/evidence/phase5.8/frontend-unit-tests.log` |
| QA-03 | Express Regression | `npm test` di `backend/`: 133 total, 132 lulus, 0 gagal, 1 dilewati (symlink Windows), exit code `0` | PASS | `docs/evidence/phase5.8/express-regression.log` |
| QA-04..QA-19 | Browser, Cross-Module, Isolasi, Responsif 1440/768/390, A11y | 0 console error, 0 page-level horizontal overflow, proteksi rute admin teruji | PASS | `docs/evidence/phase5.8/browser-verification.md` |
| QA-20 | Inventaris Rute & Defect Register | Seluruh 22 rute terinventarisasi; 2 temuan `notice-error` pada inventaris telah diperbaiki | PASS | `docs/evidence/phase5.8/route-inventory.md`, `docs/evidence/phase5.8/defect-register.md` |
