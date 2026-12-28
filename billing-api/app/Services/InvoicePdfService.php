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

        $letterheadLogo = null;
        $letterheadAddress = null;
        $logoPath = Storage::disk('local')->path('billing/letterhead/logo.png');
        $letterheadPath = Storage::disk('local')->path('billing/letterhead/letterhead.png');
        if (is_file($logoPath)) {
            $letterheadLogo = 'data:image/png;base64,'.base64_encode((string) file_get_contents($logoPath));
        }
        if (is_file($letterheadPath)) {
            $letterheadAddress = 'data:image/png;base64,'.base64_encode((string) file_get_contents($letterheadPath));
        }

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
            'letterheadLogo' => $letterheadLogo,
            'letterheadAddress' => $letterheadAddress,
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
