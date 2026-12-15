<?php

namespace App\Services;

use App\Jobs\SyncInvoicePdfToNextcloudJob;
use App\Models\Invoice;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Support\Facades\Storage;

class InvoicePdfService
{
    public function generateAndStore(Invoice $invoice): string
    {
        $invoice->loadMissing(['customer', 'items', 'payments']);

        $diskName = (string) config('billing.pdf_disk', 'billing_pdfs');
        $disk = Storage::disk($diskName);

        $issuedAt = $invoice->issued_at ?? $invoice->created_at ?? now();
        $relativePath = sprintf(
            '%s/%s/%s.pdf',
            $issuedAt->format('Y'),
            $issuedAt->format('m'),
            $invoice->invoice_number
        );

        $pdfBinary = Pdf::loadView('pdf.invoice', [
            'invoice' => $invoice,
            'companyName' => config('billing.company_name'),
            'companyAddress' => config('billing.company_address'),
            'bankAccountInfo' => config('billing.bank_account_info'),
        ])->setPaper('a4')->output();

        $disk->put($relativePath, $pdfBinary, ['visibility' => 'private']);

        $fullPath = $disk->path($relativePath);
        if (is_file($fullPath)) {
            @chmod($fullPath, 0600);
        }

        $syncEnabled = (bool) config('nextcloud.enabled', false);

        $invoice->forceFill([
            'pdf_disk' => $diskName,
            'pdf_path' => $relativePath,
            'pdf_sha256' => hash('sha256', $pdfBinary),
            'remote_sync_status' => $syncEnabled ? Invoice::SYNC_PENDING : Invoice::SYNC_DISABLED,
        ])->save();

        if ($syncEnabled) {
            SyncInvoicePdfToNextcloudJob::dispatch($invoice->id);
        }

        return $relativePath;
    }
}
