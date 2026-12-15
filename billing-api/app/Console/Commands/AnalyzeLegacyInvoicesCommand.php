<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;

class AnalyzeLegacyInvoicesCommand extends Command
{
    protected $signature = 'billing:analyze-legacy-invoices {--path= : Path to legacy portal.json (read-only)}';

    protected $description = 'Read-only analysis of legacy Express portal.json invoices for Phase 3 migration planning';

    public function handle(): int
    {
        $filePath = $this->option('path') ?: (string) config('billing.legacy_portal_json_path');
        if (! is_file($filePath) || ! is_readable($filePath)) {
            $this->error("Legacy portal.json tidak ditemukan atau tidak dapat dibaca: {$filePath}");

            return self::FAILURE;
        }

        $handle = fopen($filePath, 'rb');
        if ($handle === false) {
            $this->error('Gagal membuka file portal.json dalam mode read-only.');

            return self::FAILURE;
        }

        try {
            $raw = stream_get_contents($handle);
        } finally {
            fclose($handle);
        }

        $decoded = json_decode((string) $raw, true);
        if (! is_array($decoded) || ! isset($decoded['invoices']) || ! is_array($decoded['invoices'])) {
            $this->error('Struktur portal.json tidak memiliki array invoices yang valid.');

            return self::FAILURE;
        }

        $invoices = $decoded['invoices'];
        $seenIds = [];
        $duplicateIds = [];
        $statuses = [];
        $customerEmails = [];
        $invalidCount = 0;

        foreach ($invoices as $invoice) {
            $id = (string) ($invoice['id'] ?? '');
            if ($id === '') {
                $invalidCount += 1;
                continue;
            }
            if (isset($seenIds[$id])) {
                $duplicateIds[] = $id;
            }
            $seenIds[$id] = true;

            $status = (string) ($invoice['status'] ?? 'unknown');
            $statuses[$status] = ($statuses[$status] ?? 0) + 1;

            $email = strtolower(trim((string) ($invoice['customerEmail'] ?? '')));
            if ($email !== '') {
                $customerEmails[$email] = true;
            }
        }

        $report = [
            'mode' => 'read_only',
            'total_legacy_invoices' => count($invoices),
            'unique_customer_emails' => count($customerEmails),
            'status_breakdown' => $statuses,
            'duplicate_invoice_ids' => $duplicateIds,
            'invalid_records' => $invalidCount,
        ];

        $this->line(json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

        return self::SUCCESS;
    }
}
