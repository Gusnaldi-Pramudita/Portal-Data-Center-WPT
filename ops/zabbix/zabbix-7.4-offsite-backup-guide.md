# Zabbix 7.4 Offsite Backup Monitoring Guide (WPTech Staging)

Target host technical name: `103.234.19.137`  
Zabbix version: `7.4.x`  
Agent: Zabbix Agent 2 (`zabbix_agent2`)

> **Catatan keamanan:** Jangan memodifikasi Zabbix Server atau Telegram action secara otomatis dari skrip. Terapkan item dan trigger di bawah ini melalui UI/API Zabbix secara terkendali oleh operator.

## 1. Master Item (Zabbix Agent)

- **Name:** `WPTech Staging Offsite Backup Raw Status`
- **Type:** `Zabbix agent`
- **Key:** `wptech.backup.offsite.status` (Phase 2 staging) dan `wptech.billing.offsite.status` (Phase 3 MySQL billing + PDF)
- **Type of information:** `Text`
- **Update interval:** `15m` (atau `1h`; skrip bersifat read-only dan ringan)
- **History:** `7d`

Contoh output JSON:

```json
{
  "status": "ok",
  "checkedAt": "2026-12-10T03:35:12.000Z",
  "latestOffsiteBackupId": "wptech-staging-20261210T022217.701Z",
  "lastSuccessAt": "2026-12-10T03:35:10.000Z",
  "ageSeconds": 600,
  "maxAgeSeconds": 100800,
  "ciphertextRetrievalVerified": true,
  "lastAttemptAt": "2026-12-10T03:35:10.000Z",
  "lastAttemptStatus": "success",
  "failedBackupId": null,
  "partialUploadDetected": false,
  "latestLocalBackupId": "wptech-staging-20261210T022217.701Z",
  "latestLocalCoveredByOffsite": true,
  "errorCategory": null
}
```

## 2. Dependent Items & JSONPath Preprocessing

Buat *Dependent items* dengan master item `wptech.backup.offsite.status`:

| Item Name | Key | Type of info | Preprocessing (JSONPath) |
|---|---|---|---|
| Offsite Backup Overall Status | `wptech.backup.offsite.state` | Character | `$.status` |
| Latest Offsite Backup ID | `wptech.backup.offsite.latest_id` | Character | `$.latestOffsiteBackupId` |
| Offsite Backup Age (seconds) | `wptech.backup.offsite.age` | Numeric (unsigned) | `$.ageSeconds` (Custom on fail: Set value `-1`) |
| Offsite Retrieval Verified | `wptech.backup.offsite.verified` | Character | `$.ciphertextRetrievalVerified` |
| Offsite Partial Upload Detected | `wptech.backup.offsite.partial` | Character | `$.partialUploadDetected` |
| Latest Local Covered By Offsite | `wptech.backup.offsite.local_covered` | Character | `$.latestLocalCoveredByOffsite` |
| Offsite Error Category | `wptech.backup.offsite.error_category` | Character | `$.errorCategory` |

## 3. Trigger Expressions (Zabbix 7.4)

1. **Critical — Offsite Backup Critical / Failed**
   - Expression: `last(/103.234.19.137/wptech.backup.offsite.state)="critical" or last(/103.234.19.137/wptech.backup.offsite.state)="error"`
   - Severity: `High`
   - Recovery expression: `last(/103.234.19.137/wptech.backup.offsite.state)="ok"`

2. **High — Google Drive OAuth Token Expired**
   - Expression: `last(/103.234.19.137/wptech.backup.offsite.error_category)="oauth_token_expired"`
   - Severity: `High`

3. **High — Partial Offsite Upload Detected**
   - Expression: `last(/103.234.19.137/wptech.backup.offsite.partial)="true"`
   - Severity: `High`

4. **Average — Offsite Backup Stale (> 28 jam)**
   - Expression: `last(/103.234.19.137/wptech.backup.offsite.age)>100800 or last(/103.234.19.137/wptech.backup.offsite.age)=-1`
   - Severity: `Average`

5. **Warning — Latest Local Backup Not Yet Covered Offsite**
   - Expression: `last(/103.234.19.137/wptech.backup.offsite.local_covered)="false"`
   - Severity: `Warning`
   - *Catatan:* Berikan delay/hysteresis (mis. `min(/103.234.19.137/wptech.backup.offsite.local_covered,#2)="false"` atau `#4`) agar tidak memicu false-positive di jendela antara backup lokal (02:15) dan offsite (03:30).

## 4. Recovery Guidance per Error Category

- `tls_verification_required` / `tls_certificate_error`: Transfer Nextcloud (`wptech-cloud:`) ditolak secara *fail-closed* karena rantai sertifikat TLS `https://cloud.wpt.net.id` belum valid atau gagal diverifikasi. Perbaiki rantai sertifikat TLS di Nextcloud/TrueNAS, verifikasi dengan `rclone lsf --config /etc/wptech/rclone.conf wptech-cloud:WPTech-Portal`, lalu aktifkan `WPTECH_NEXTCLOUD_OFFSITE_ENABLED=true`.
- `remote_partial_upload`: Folder `<backupId>` di Nextcloud berisi artefak tidak lengkap. Periksa isi folder `wptech-cloud:WPTech-Portal/Backups/.../<backupId>` dengan `sudo rclone lsf --config /etc/wptech/rclone.conf ...`. Jangan menimpa secara paksa; verifikasi atau pindahkan folder parsial secara manual setelah audit, lalu jalankan ulang service.
- `checksum_mismatch`: SHA-256 ciphertext yang diunduh ulang tidak cocok dengan file lokal. Periksa stabilitas jaringan/integritas file, inspeksi folder remote, dan lakukan ekspor ulang pada snapshot terverifikasi berikutnya.
- `stale_local_backup` / `invalid_local_backup` / `no_verified_local_backup`: Periksa status `wptech-staging-backup.service` dan `wptech.backup.status`. Perbaiki backup lokal terlebih dahulu sebelum menjalankan ekspor offsite.
- `local_backup_in_progress`: Backup lokal masih berjalan saat offsite dimulai. Tunggu backup lokal selesai, lalu jalankan `sudo systemctl start wptech-staging-offsite-backup.service`.
