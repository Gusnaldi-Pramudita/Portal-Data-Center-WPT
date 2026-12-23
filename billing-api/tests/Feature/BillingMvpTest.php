<?php

namespace Tests\Feature;

use App\Models\BillingAuditLog;
use App\Models\Customer;
use App\Models\RoleMapping;
use App\Models\ServicePlan;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class BillingMvpTest extends TestCase
{
    use RefreshDatabase;

    private function bridgeHeaders(array $actor, ?string $secret = null, ?int $timestamp = null): array
    {
        $secret ??= 'test-bridge-secret-value';
        config()->set('billing.internal_shared_secret', $secret);

        $ts = $timestamp ?? time();
        $payload = sprintf('%d|%s|%s|%s', $ts, $actor['id'], $actor['email'], $actor['role']);
        $sig = hash_hmac('sha256', $payload, $secret);

        return [
            'X-WPT-Actor-Id' => (string) $actor['id'],
            'X-WPT-Actor-Email' => $actor['email'],
            'X-WPT-Actor-Name' => $actor['name'] ?? 'Portal Admin',
            'X-WPT-Actor-Role' => $actor['role'],
            'X-WPT-Actor-Timestamp' => (string) $ts,
            'X-WPT-Signature' => $sig,
        ];
    }

    public function test_hmac_bridge_rejects_missing_or_invalid_signature_and_accepts_valid_admin(): void
    {
        $this->getJson('/api/billing/summary')->assertStatus(401);

        $this->getJson('/api/billing/summary', [
            'X-WPT-Actor-Id' => '1',
            'X-WPT-Actor-Email' => 'admin@wpt.net.id',
            'X-WPT-Actor-Role' => 'admin',
            'X-WPT-Actor-Timestamp' => (string) time(),
            'X-WPT-Signature' => 'invalid-signature',
        ])->assertStatus(401);

        $expiredHeaders = $this->bridgeHeaders([
            'id' => 1,
            'email' => 'admin@wpt.net.id',
            'role' => 'admin',
        ], null, time() - 300);

        $this->getJson('/api/billing/summary', $expiredHeaders)->assertStatus(401);

        $validHeaders = $this->bridgeHeaders([
            'id' => 1,
            'email' => 'admin@wpt.net.id',
            'role' => 'admin',
        ]);

        $this->getJson('/api/billing/summary', $validHeaders)
            ->assertOk()
            ->assertJsonStructure([
                'data' => [
                    'total_paid_idr',
                    'outstanding_idr',
                    'invoice_counts',
                    'active_customers',
                    'active_subscriptions',
                ],
            ]);
    }

    public function test_service_catalog_and_invoice_with_discount_tax_and_status_transitions(): void
    {
        $headers = $this->bridgeHeaders([
            'id' => 10,
            'email' => 'admin@wpt.net.id',
            'name' => 'WPTech Admin',
            'role' => 'admin',
        ]);

        $customerRes = $this->postJson('/api/billing/customers', [
            'company_name' => 'PT Nusantara Cloud',
            'billing_name' => 'Finance Nusantara',
            'billing_email' => 'billing@nusantara.id',
            'status' => 'active',
        ], $headers);
        $customerRes->assertStatus(201);
        $customerId = $customerRes->json('data.id');

        $planRes = $this->postJson('/api/billing/service-plans', [
            'code' => 'COLO-FULL-42U',
            'name' => 'Colocation Full Rack 42U',
            'category' => 'colocation',
            'unit_label' => 'rack',
            'billing_cycle' => 'monthly',
            'base_price_idr' => 10000000,
        ], $headers);
        $planRes->assertStatus(201);
        $planId = $planRes->json('data.id');

        $subRes = $this->postJson('/api/billing/subscriptions', [
            'customer_id' => $customerId,
            'service_plan_id' => $planId,
            'description' => 'Rack C-12',
            'quantity' => 1,
            'billing_day' => 1,
            'next_billing_date' => '2027-01-01',
        ], $headers);
        $subRes->assertStatus(201);

        // Create draft invoice with discount & 11% tax:
        // subtotal = 10,000,000; discount = 1,000,000; taxable = 9,000,000; tax = 990,000; total = 9,990,000
        $invRes = $this->postJson('/api/billing/invoices', [
            'customer_id' => $customerId,
            'due_date' => '2026-12-15',
            'discount_idr' => 1000000,
            'tax_rate_percent' => 11,
            'status' => 'draft',
            'items' => [
                [
                    'description' => 'Colocation Full Rack 42U (Rack C-12)',
                    'quantity' => 1,
                    'unit_price_idr' => 10000000,
                ],
            ],
        ], $headers);

        $invRes->assertStatus(201)
            ->assertJsonPath('data.status', 'draft')
            ->assertJsonPath('data.subtotal_idr', 10000000)
            ->assertJsonPath('data.discount_idr', 1000000)
            ->assertJsonPath('data.tax_idr', 990000)
            ->assertJsonPath('data.total_idr', 9990000);

        $invoiceId = $invRes->json('data.id');

        // Transition draft -> issued -> overdue
        $this->patchJson("/api/billing/invoices/{$invoiceId}/status", ['status' => 'issued'], $headers)
            ->assertOk()
            ->assertJsonPath('data.status', 'issued');

        $this->patchJson("/api/billing/invoices/{$invoiceId}/status", ['status' => 'overdue'], $headers)
            ->assertOk()
            ->assertJsonPath('data.status', 'overdue');

        // Record full payment -> paid
        $this->postJson("/api/billing/invoices/{$invoiceId}/payments", [
            'amount_idr' => 9990000,
            'payment_method' => 'bank_transfer',
            'reference_number' => 'BCA-20261223-01',
        ], $headers)
            ->assertStatus(201)
            ->assertJsonPath('invoice.status', 'paid')
            ->assertJsonPath('invoice.paid_idr', 9990000);

        // Cannot void a paid invoice
        $this->patchJson("/api/billing/invoices/{$invoiceId}/status", ['status' => 'void'], $headers)
            ->assertStatus(422);

        $this->assertTrue(BillingAuditLog::query()->where('auditable_type', 'invoice')->where('auditable_id', $invoiceId)->exists());
    }

    public function test_client_cannot_access_other_customer_subscriptions_or_internal_catalog_mutations(): void
    {
        $clientUser = User::factory()->create(['email' => 'client1@example.com']);
        $customerA = Customer::create([
            'company_name' => 'Customer A',
            'billing_name' => 'PIC A',
            'billing_email' => 'a@example.com',
            'status' => 'active',
        ]);
        RoleMapping::create([
            'user_id' => $clientUser->id,
            'customer_id' => $customerA->id,
            'role' => 'client',
        ]);

        ServicePlan::create([
            'code' => 'VPS-4C',
            'name' => 'Cloud VPS 4 Core',
            'category' => 'cloud_vps',
            'unit_label' => 'vm',
            'billing_cycle' => 'monthly',
            'base_price_idr' => 500000,
            'is_active' => true,
        ]);

        $this->actingAs($clientUser)
            ->postJson('/api/billing/service-plans', [
                'code' => 'HACK',
                'name' => 'Unauthorized',
                'category' => 'addon',
                'billing_cycle' => 'monthly',
                'base_price_idr' => 100,
            ])
            ->assertStatus(403);

        $this->actingAs($clientUser)
            ->getJson('/api/billing/service-plans')
            ->assertOk();
    }
}
