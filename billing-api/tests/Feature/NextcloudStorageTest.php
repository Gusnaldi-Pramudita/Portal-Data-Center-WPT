<?php

namespace Tests\Feature;

use App\Jobs\SyncInvoicePdfToNextcloudJob;
use App\Models\Customer;
use App\Models\Invoice;
use App\Models\RoleMapping;
use App\Models\User;
use App\Services\NextcloudWebDavService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Tests\TestCase;

class NextcloudStorageTest extends TestCase
{
    use RefreshDatabase;

    private function createUserWithRole(string $role, ?Customer $customer = null): User
    {
        $user = User::factory()->create();
        RoleMapping::create([
            'user_id' => $user->id,
            'role' => $role,
            'customer_id' => $customer?->id,
            'is_active' => true,
        ]);

        return $user;
    }

    private function createCustomer(string $company, string $email): Customer
    {
        return Customer::create([
            'company_name' => $company,
            'billing_name' => 'Billing PIC',
            'billing_email' => $email,
            'status' => 'active',
        ]);
    }

    public function test_nextcloud_sync_is_disabled_by_default_until_tls_is_verified(): void
    {
        Storage::fake('billing_pdfs');
        Http::fake();
        config()->set('nextcloud.enabled', false);

        $finance = $this->createUserWithRole(RoleMapping::ROLE_FINANCE);
        $customer = $this->createCustomer('PT TLS Gate', 'tls@tenant.test');

        $response = $this->actingAs($finance)->postJson('/api/billing/invoices', [
            'customer_id' => $customer->id,
            'items' => [['description' => 'Rack 42U', 'quantity' => 1, 'unit_price_idr' => 5000000]],
        ]);

        $response->assertCreated();
        $invoice = Invoice::findOrFail($response->json('data.id'));
        $this->assertSame(Invoice::SYNC_DISABLED, $invoice->remote_sync_status);
        $this->assertNull($invoice->remote_path);
        Http::assertNothingSent();
    }

    public function test_nextcloud_webdav_uploads_dummy_pdf_verifies_sha256_and_enforces_customer_isolation(): void
    {
        Storage::fake('billing_pdfs');
        config()->set('nextcloud.enabled', true);
        config()->set('nextcloud.base_url', 'https://cloud.wpt.net.id/remote.php/dav/files/wptech-billing');
        config()->set('nextcloud.username', 'wptech-billing');
        config()->set('nextcloud.password', 'synthetic-test-password');
        config()->set('nextcloud.base_path', 'WPTech-Portal/Billing/Invoices');

        $storedObjects = [];
        Http::fake(function (Request $request) use (&$storedObjects) {
            if ($request->method() === 'MKCOL') {
                return Http::response('', 201);
            }
            if ($request->method() === 'PUT') {
                $storedObjects[$request->url()] = $request->body();

                return Http::response('', 201);
            }
            if ($request->method() === 'GET') {
                $body = $storedObjects[$request->url()] ?? null;

                return $body !== null ? Http::response($body, 200) : Http::response('Not found', 404);
            }

            return Http::response('Method not allowed', 405);
        });

        $finance = $this->createUserWithRole(RoleMapping::ROLE_FINANCE);
        $customerA = $this->createCustomer('PT Alpha', 'alpha@tenant.test');
        $customerB = $this->createCustomer('PT Beta', 'beta@tenant.test');
        $clientA = $this->createUserWithRole(RoleMapping::ROLE_CLIENT, $customerA);
        $clientB = $this->createUserWithRole(RoleMapping::ROLE_CLIENT, $customerB);

        $invoiceData = $this->actingAs($finance)->postJson('/api/billing/invoices', [
            'customer_id' => $customerA->id,
            'items' => [['description' => 'Colocation 2U', 'quantity' => 1, 'unit_price_idr' => 2500000]],
        ])->assertCreated()->json('data');

        $invoice = Invoice::findOrFail($invoiceData['id']);
        $this->assertSame(Invoice::SYNC_SYNCED, $invoice->remote_sync_status);
        $this->assertSame('nextcloud_webdav', $invoice->remote_disk);
        $this->assertStringStartsWith(
            "WPTech-Portal/Billing/Invoices/customer-{$customerA->id}/",
            (string) $invoice->remote_path
        );
        $this->assertNotNull($invoice->remote_synced_at);

        // Delete local PDF to verify authorized download fallback from Nextcloud WebDAV
        Storage::disk('billing_pdfs')->delete($invoice->pdf_path);
        Storage::disk('billing_pdfs')->assertMissing($invoice->pdf_path);

        $this->actingAs($clientA)->get("/api/billing/invoices/{$invoice->id}/pdf")->assertOk();
        $this->actingAs($clientB)->get("/api/billing/invoices/{$invoice->id}/pdf")->assertForbidden();
    }

    public function test_nextcloud_sync_records_failed_status_on_upload_error(): void
    {
        Storage::fake('billing_pdfs');
        config()->set('nextcloud.enabled', true);
        config()->set('nextcloud.base_url', 'https://cloud.wpt.net.id/remote.php/dav/files/wptech-billing');
        config()->set('nextcloud.username', 'wptech-billing');
        config()->set('nextcloud.password', 'synthetic-test-password');

        Http::fake([
            '*' => Http::response('Service Unavailable', 503),
        ]);

        $customer = $this->createCustomer('PT Fail', 'fail@tenant.test');
        Storage::disk('billing_pdfs')->put('2026/12/INV-2026-000099.pdf', '%PDF-1.4 dummy');
        $invoice = Invoice::create([
            'invoice_number' => 'INV-2026-000099',
            'customer_id' => $customer->id,
            'currency' => 'IDR',
            'subtotal_idr' => 100000,
            'tax_rate_percent' => 11,
            'tax_idr' => 11000,
            'total_idr' => 111000,
            'paid_idr' => 0,
            'status' => Invoice::STATUS_ISSUED,
            'issued_at' => now(),
            'due_date' => now()->addDays(14)->toDateString(),
            'pdf_disk' => 'billing_pdfs',
            'pdf_path' => '2026/12/INV-2026-000099.pdf',
            'pdf_sha256' => hash('sha256', '%PDF-1.4 dummy'),
            'remote_sync_status' => Invoice::SYNC_PENDING,
        ]);

        $this->expectException(RuntimeException::class);
        try {
            (new SyncInvoicePdfToNextcloudJob($invoice->id))->handle(
                app(NextcloudWebDavService::class),
                app(\App\Services\AuditLogger::class)
            );
        } finally {
            $fresh = $invoice->fresh();
            $this->assertSame(Invoice::SYNC_FAILED, $fresh->remote_sync_status);
            $this->assertSame('nextcloud_mkcol_failed', $fresh->remote_sync_error);
        }
    }
}
