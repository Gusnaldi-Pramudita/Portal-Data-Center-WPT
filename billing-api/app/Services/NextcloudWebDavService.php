<?php

namespace App\Services;

use App\Models\Invoice;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class NextcloudWebDavService
{
    public function isEnabled(): bool
    {
        return (bool) config('nextcloud.enabled', false);
    }

    public function buildRemotePath(Invoice $invoice): string
    {
        $basePath = trim((string) config('nextcloud.base_path', 'WPTech-Portal/Billing/Invoices'), '/');
        $issuedAt = $invoice->issued_at ?? $invoice->created_at ?? now();

        return sprintf(
            '%s/customer-%d/%s/%s/%s.pdf',
            $basePath,
            (int) $invoice->customer_id,
            $issuedAt->format('Y'),
            $issuedAt->format('m'),
            $invoice->invoice_number
        );
    }

    public function uploadAndVerify(Invoice $invoice, string $pdfBinary, string $expectedSha256): string
    {
        $this->assertConfigured();
        $remotePath = $this->buildRemotePath($invoice);
        $this->ensureDirectoriesExist(dirname($remotePath));

        $url = $this->buildUrl($remotePath);
        $uploadResponse = $this->client()
            ->withBody($pdfBinary, 'application/pdf')
            ->put($url);

        if (! $uploadResponse->successful()) {
            throw new RuntimeException('nextcloud_upload_failed');
        }

        $downloadedBinary = $this->downloadBinary($remotePath);
        if (hash('sha256', $downloadedBinary) !== $expectedSha256) {
            throw new RuntimeException('nextcloud_checksum_mismatch');
        }

        return $remotePath;
    }

    public function downloadAndVerify(Invoice $invoice): string
    {
        $this->assertConfigured();
        if (! $invoice->remote_path || $invoice->remote_sync_status !== Invoice::SYNC_SYNCED) {
            throw new RuntimeException('nextcloud_remote_unavailable');
        }

        $binary = $this->downloadBinary($invoice->remote_path);
        if ($invoice->pdf_sha256 && hash('sha256', $binary) !== $invoice->pdf_sha256) {
            throw new RuntimeException('nextcloud_checksum_mismatch');
        }

        return $binary;
    }

    private function downloadBinary(string $remotePath): string
    {
        $response = $this->client()->get($this->buildUrl($remotePath));
        if (! $response->successful()) {
            throw new RuntimeException('nextcloud_download_failed');
        }

        return $response->body();
    }

    private function ensureDirectoriesExist(string $directoryPath): void
    {
        $segments = array_values(array_filter(explode('/', trim($directoryPath, '/'))));
        $current = '';

        foreach ($segments as $segment) {
            if ($segment === '.' || $segment === '..') {
                throw new RuntimeException('nextcloud_invalid_path');
            }
            $current = $current === '' ? $segment : "{$current}/{$segment}";
            $response = $this->client()->send('MKCOL', $this->buildUrl($current));
            // 201 Created, 405 Method Not Allowed (already exists), 301/409 handled strictly
            if (! in_array($response->status(), [200, 201, 204, 405], true)) {
                throw new RuntimeException('nextcloud_mkcol_failed');
            }
        }
    }

    private function client(): PendingRequest
    {
        if (config('nextcloud.verify_tls', true) !== true) {
            throw new RuntimeException('nextcloud_tls_verification_required');
        }

        return Http::withBasicAuth(
            (string) config('nextcloud.username'),
            (string) config('nextcloud.password')
        )
            ->withOptions(['verify' => true])
            ->timeout((int) config('nextcloud.timeout_seconds', 30));
    }

    private function buildUrl(string $remotePath): string
    {
        $baseUrl = rtrim((string) config('nextcloud.base_url'), '/');
        $encoded = implode('/', array_map('rawurlencode', explode('/', ltrim($remotePath, '/'))));

        return "{$baseUrl}/{$encoded}";
    }

    private function assertConfigured(): void
    {
        if (! $this->isEnabled()) {
            throw new RuntimeException('nextcloud_disabled');
        }
        $baseUrl = (string) config('nextcloud.base_url');
        if (! str_starts_with($baseUrl, 'https://') ||
            config('nextcloud.username') === '' ||
            config('nextcloud.password') === '') {
            throw new RuntimeException('nextcloud_config_incomplete');
        }
    }
}
