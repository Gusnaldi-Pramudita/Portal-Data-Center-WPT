<?php

namespace Tests\Feature;

use App\Jobs\SendInvoiceEmailJob;
use App\Models\BillingAuditLog;
use App\Models\Customer;
use App\Models\EmailDelivery;
use App\Models\Invoice;
use App\Models\RoleMapping;
use App\Models\ServicePlan;
use App\Models\Subscription;
use App\Models\User;
use App\Services\EmailDeliveryService;
use App\Services\InvoiceNumberService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class BillingFoundationTest extends TestCase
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

    public function test_unauthenticated_requests_to_billing_api_are_rejected(): void
    {
        $this->getJson('/api/billing/customers')->assertUnauthorized();
        $this->getJson('/api/billing/invoices')->assertUnauthorized();
        $this->postJson('/api/billing/invoices', [])->assertUnauthorized();
    }

    public function test_finance_can_create_multi_item_invoice_with_configurable_tax_and_private_pdf(): void
    {
        Storage::fake('billing_pdfs');
        config()->set('billing.tax_rate_percent', 12);
        config()->set('billing.default_due_days', 21);

        $finance = $this->createUserWithRole(RoleMapping::ROLE_FINANCE);
        $customer = $this->createCustomer('PT Nusantara Cloud', 'billing@nusantara.test');

        // Pre-seed a historical/colliding invoice number to verify collision avoidance
        $year = (int) now()->format('Y');
        Invoice::create([
            'invoice_number' => sprintf('INV-%04d-000001', $year),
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
        ]);

        $response = $this->actingAs($finance)->postJson('/api/billing/invoices', [
            'customer_id' => $customer->id,
            'items' => [
                [
                    'description' => 'Colocation 1U Rack A-03',
                    'quantity' => 2,
                    'unit_price_idr' => 1500000,
                ],
                [
                    'description' => 'Cross-connect Fiber',
                    'quantity' => 1,
                    'unit_price_idr' => 500000,
                ],
            ],
        ]);

        $response->assertCreated();
        $data = $response->json('data');

        $this->assertSame(sprintf('INV-%04d-000002', $year), $data['invoice_number']);
        $this->assertSame(3500000, $data['subtotal_idr']);
        $this->assertSame(12, $data['tax_rate_percent']);
        $this->assertSame(420000, $data['tax_idr']);
        $this->assertSame(3920000, $data['total_idr']);
        $this->assertCount(2, $data['items']);
        $this->assertNotEmpty($data['pdf_path']);
        $this->assertNotEmpty($data['pdf_sha256']);

        Storage::disk('billing_pdfs')->assertExists($data['pdf_path']);
        $this->assertDatabaseHas('billing_audit_logs', [
            'event' => 'invoice.issued',
            'auditable_id' => $data['id'],
            'actor_user_id' => $finance->id,
        ]);
    }

    public function test_duplicate_recurring_invoice_for_same_subscription_and_period_is_rejected(): void
    {
        Storage::fake('billing_pdfs');

        $finance = $this->createUserWithRole(RoleMapping::ROLE_FINANCE);
        $customer = $this->createCustomer('PT Awan Data', 'finance@awandata.test');
        $plan = ServicePlan::create([
            'code' => 'COLO-1U',
            'name' => 'Colocation 1U',
            'billing_cycle' => 'monthly',
            'base_price_idr' => 2000000,
            'is_active' => true,
        ]);
        $subscription = Subscription::create([
            'customer_id' => $customer->id,
            'service_plan_id' => $plan->id,
            'description' => 'Colocation 1U A-01',
            'quantity' => 1,
            'unit_price_idr' => 2000000,
            'billing_day' => 1,
            'next_billing_date' => '2026-12-01',
            'status' => 'active',
        ]);

        $payload = [
            'customer_id' => $customer->id,
            'items' => [
                [
                    'subscription_id' => $subscription->id,
                    'description' => 'Colocation 1U A-01 (Desember 2026)',
                    'quantity' => 1,
                    'unit_price_idr' => 2000000,
                    'period_start' => '2026-12-01',
                    'period_end' => '2026-12-31',
                ],
            ],
        ];

        $this->actingAs($finance)->postJson('/api/billing/invoices', $payload)->assertCreated();
        $this->actingAs($finance)->postJson('/api/billing/invoices', $payload)->assertStatus(409);

        // Next month period succeeds
        $payload['items'][0]['period_start'] = '2027-01-01';
        $payload['items'][0]['period_end'] = '2027-01-31';
        $this->actingAs($finance)->postJson('/api/billing/invoices', $payload)->assertCreated();
    }

    public function test_client_isolation_enforced_for_invoices_pdfs_and_mutations(): void
    {
        Storage::fake('billing_pdfs');

        $finance = $this->createUserWithRole(RoleMapping::ROLE_FINANCE);
        $customerA = $this->createCustomer('Customer A', 'a@tenant.test');
        $customerB = $this->createCustomer('Customer B', 'b@tenant.test');
        $clientA = $this->createUserWithRole(RoleMapping::ROLE_CLIENT, $customerA);

        $invA = $this->actingAs($finance)->postJson('/api/billing/invoices', [
            'customer_id' => $customerA->id,
            'items' => [['description' => 'Service A', 'quantity' => 1, 'unit_price_idr' => 1000000]],
        ])->json('data');

        $invB = $this->actingAs($finance)->postJson('/api/billing/invoices', [
            'customer_id' => $customerB->id,
            'items' => [['description' => 'Service B', 'quantity' => 1, 'unit_price_idr' => 2000000]],
        ])->json('data');

        // Client A sees only Invoice A
        $list = $this->actingAs($clientA)->getJson('/api/billing/invoices')->assertOk()->json('data');
        $this->assertCount(1, $list);
        $this->assertSame($invA['id'], $list[0]['id']);

        // Client A can download own PDF, denied on Customer B
        $this->actingAs($clientA)->get("/api/billing/invoices/{$invA['id']}/pdf")->assertOk();
        $this->actingAs($clientA)->getJson("/api/billing/invoices/{$invB['id']}")->assertForbidden();
        $this->actingAs($clientA)->get("/api/billing/invoices/{$invB['id']}/pdf")->assertForbidden();
        $this->actingAs($clientA)->getJson("/api/billing/customers/{$customerB->id}")->assertForbidden();

        // Client A cannot issue invoices or record payments
        $this->actingAs($clientA)->postJson('/api/billing/invoices', [
            'customer_id' => $customerA->id,
            'items' => [['description' => 'Self-issue', 'quantity' => 1, 'unit_price_idr' => 1000]],
        ])->assertForbidden();

        $this->actingAs($clientA)->postJson("/api/billing/invoices/{$invA['id']}/payments", [
            'amount_idr' => 1000,
            'payment_method' => 'manual',
        ])->assertForbidden();
    }

    public function test_payment_transactions_update_invoice_status_and_reject_overpayment(): void
    {
        Storage::fake('billing_pdfs');

        $finance = $this->createUserWithRole(RoleMapping::ROLE_FINANCE);
        $customer = $this->createCustomer('PT Bayar', 'pay@tenant.test');

        $invoice = $this->actingAs($finance)->postJson('/api/billing/invoices', [
            'customer_id' => $customer->id,
            'tax_rate_percent' => 0,
            'items' => [['description' => 'Dedicated Rack', 'quantity' => 1, 'unit_price_idr' => 1000000]],
        ])->json('data');

        // Partial payment
        $partial = $this->actingAs($finance)->postJson("/api/billing/invoices/{$invoice['id']}/payments", [
            'amount_idr' => 400000,
            'payment_method' => 'bank_transfer',
            'reference_number' => 'TRF-001',
        ]);
        $partial->assertCreated();
        $this->assertSame(Invoice::STATUS_PARTIALLY_PAID, $partial->json('invoice.status'));
        $this->assertSame(400000, $partial->json('invoice.paid_idr'));

        // Overpayment rejected
        $this->actingAs($finance)->postJson("/api/billing/invoices/{$invoice['id']}/payments", [
            'amount_idr' => 700000,
            'payment_method' => 'bank_transfer',
        ])->assertStatus(422);

        // Remaining balance settles invoice
        $final = $this->actingAs($finance)->postJson("/api/billing/invoices/{$invoice['id']}/payments", [
            'amount_idr' => 600000,
            'payment_method' => 'virtual_account',
            'reference_number' => 'VA-002',
        ]);
        $final->assertCreated();
        $this->assertSame(Invoice::STATUS_PAID, $final->json('invoice.status'));
        $this->assertSame(1000000, $final->json('invoice.paid_idr'));
        $this->assertNotNull($final->json('invoice.paid_at'));

        $this->assertSame(2, BillingAuditLog::where('event', 'payment.recorded')->count());
    }

    public function test_email_delivery_prevents_duplicate_sends_and_guards_unknown_status(): void
    {
        Mail::fake();
        Storage::fake('billing_pdfs');

        $finance = $this->createUserWithRole(RoleMapping::ROLE_FINANCE);
        $customer = $this->createCustomer('PT Mail', 'mail@tenant.test');
        $invoiceId = $this->actingAs($finance)->postJson('/api/billing/invoices', [
            'customer_id' => $customer->id,
            'items' => [['description' => 'Bandwidth 1Gbps', 'quantity' => 1, 'unit_price_idr' => 3000000]],
        ])->json('data.id');

        $invoice = Invoice::findOrFail($invoiceId);
        $service = app(EmailDeliveryService::class);

        $first = $service->queueInvoiceEmail($invoice, 'invoice_issued', 'inv-key-1', $finance);
        $this->assertSame(EmailDelivery::STATUS_SENT, $first->fresh()->status);

        // Second call with same idempotency key must NOT send again
        $second = $service->queueInvoiceEmail($invoice, 'invoice_issued', 'inv-key-1', $finance);
        $this->assertSame($first->id, $second->id);
        Mail::assertSentCount(1);

        // Delivery in 'unknown' state must not be auto-dispatched by job
        $unknown = EmailDelivery::create([
            'invoice_id' => $invoice->id,
            'recipient_email' => $customer->billing_email,
            'email_type' => 'reminder_due',
            'idempotency_key' => 'inv-key-unknown',
            'status' => EmailDelivery::STATUS_UNKNOWN,
        ]);
        (new SendInvoiceEmailJob($unknown->id))->handle();
        $this->assertSame(EmailDelivery::STATUS_UNKNOWN, $unknown->fresh()->status);
        Mail::assertSentCount(1);
    }

    public function test_legacy_portal_json_analysis_command_is_read_only(): void
    {
        $tempPath = tempnam(sys_get_temp_dir(), 'wpt-legacy-');
        $payload = json_encode([
            'users' => [],
            'invoices' => [
                ['id' => 'INV-2026-AB12CD', 'customerEmail' => 'klien@wpt.local', 'status' => 'Belum dibayar'],
                ['id' => 'INV-2026-EF34GH', 'customerEmail' => 'klien@wpt.local', 'status' => 'Lunas'],
            ],
        ]);
        file_put_contents($tempPath, $payload);
        $hashBefore = sha1_file($tempPath);

        try {
            $this->artisan('billing:analyze-legacy-invoices', ['--path' => $tempPath])
                ->expectsOutputToContain('"total_legacy_invoices": 2')
                ->assertSuccessful();

            $this->assertSame($hashBefore, sha1_file($tempPath));
        } finally {
            @unlink($tempPath);
        }
    }
}
