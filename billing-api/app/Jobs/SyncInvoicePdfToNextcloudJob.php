<?php

namespace App\Jobs;

use App\Models\Invoice;
use App\Services\AuditLogger;
use App\Services\NextcloudWebDavService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Throwable;

class SyncInvoicePdfToNextcloudJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    /** @var array<int, int> */
    public array $backoff = [60, 300, 900];

    public function __construct(
        public readonly int $invoiceId,
    ) {}

    public function handle(NextcloudWebDavService $nextcloud, AuditLogger $auditLogger): void
    {
        if (! $nextcloud->isEnabled()) {
            Invoice::query()
                ->where('id', $this->invoiceId)
                ->update(['remote_sync_status' => Invoice::SYNC_DISABLED]);

            return;
        }

        $invoice = DB::transaction(function (): ?Invoice {
            $locked = Invoice::query()
                ->where('id', $this->invoiceId)
                ->lockForUpdate()
                ->first();

            if (! $locked || ! $locked->pdf_disk || ! $locked->pdf_path) {
                return null;
            }

            $locked->forceFill([
                'remote_sync_status' => Invoice::SYNC_SYNCING,
                'remote_sync_attempts' => $locked->remote_sync_attempts + 1,
            ])->save();

            return $locked;
        });

        if (! $invoice) {
            return;
        }

        try {
            $disk = Storage::disk($invoice->pdf_disk);
            if (! $disk->exists($invoice->pdf_path)) {
                throw new \RuntimeException('local_pdf_missing');
            }

            $pdfBinary = $disk->get($invoice->pdf_path);
            $sha256 = $invoice->pdf_sha256 ?: hash('sha256', $pdfBinary);
            $remotePath = $nextcloud->uploadAndVerify($invoice, $pdfBinary, $sha256);

            $invoice->forceFill([
                'remote_disk' => 'nextcloud_webdav',
                'remote_path' => $remotePath,
                'remote_sync_status' => Invoice::SYNC_SYNCED,
                'remote_synced_at' => now(),
                'remote_sync_error' => null,
            ])->save();

            $auditLogger->log(
                'invoice.pdf_synced_nextcloud',
                'invoice',
                $invoice->id,
                null,
                null,
                ['remote_path' => $remotePath, 'pdf_sha256' => $sha256]
            );
        } catch (Throwable $exception) {
            $errorCode = preg_replace('/[^a-z0-9_]/', '_', strtolower($exception->getMessage()));
            $invoice->forceFill([
                'remote_sync_status' => Invoice::SYNC_FAILED,
                'remote_sync_error' => substr($errorCode ?: 'nextcloud_sync_failed', 0, 64),
            ])->save();

            throw $exception;
        }
    }
}
