<?php

namespace Database\Seeders;

use App\Models\Customer;
use App\Models\Invoice;
use App\Models\RoleMapping;
use App\Models\ServicePlan;
use App\Models\Subscription;
use App\Models\User;
use App\Services\InvoiceService;
use App\Services\PaymentService;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DemoBillingSeeder extends Seeder
{
    public function run(): void
    {
        $actor = User::firstOrCreate(
            ['email' => 'billing-admin@wpt.local'],
            ['name' => 'Billing Admin', 'password' => Hash::make('WptDemo2026!')]
        );

        RoleMapping::updateOrCreate(
            ['user_id' => $actor->id],
            [
                'external_user_id' => 'usr-billing-admin',
                'role' => 'admin',
                'customer_id' => null,
                'is_active' => true,
            ]
        );

        $plans = [
            [
                'code' => 'COLOC-1U',
                'category' => 'colocation',
                'name' => 'Colocation 1U',
                'description' => 'Rack unit 1U dengan dukungan lingkungan dan daya.',
                'billing_cycle' => 'monthly',
                'unit_label' => 'rack unit',
                'base_price_idr' => 1500000,
                'is_active' => true,
            ],
            [
                'code' => 'DEDICATED-2X',
                'category' => 'dedicated_server',
                'name' => 'Dedicated Server 2X',
                'description' => 'Server dedicated dengan dua prosesor dan ruang virtualisasi.',
                'billing_cycle' => 'monthly',
                'unit_label' => 'server',
                'base_price_idr' => 2000000,
                'is_active' => true,
            ],
            [
                'code' => 'CLOUD-VPS',
                'category' => 'cloud_vps',
                'name' => 'Cloud VPS',
                'description' => 'VPS cloud dengan pilihan CPU, RAM, dan disk.',
                'billing_cycle' => 'monthly',
                'unit_label' => 'vps',
                'base_price_idr' => 750000,
                'is_active' => true,
            ],
            [
                'code' => 'BANDWIDTH-100M',
                'category' => 'bandwidth',
                'name' => 'Bandwidth 100 Mbps',
                'description' => 'Paket bandwidth 100 Mbps untuk kebutuhan data.',
                'billing_cycle' => 'monthly',
                'unit_label' => 'koneksi',
                'base_price_idr' => 250000,
                'is_active' => true,
            ],
        ];

        foreach ($plans as $plan) {
            ServicePlan::updateOrCreate(['code' => $plan['code']], $plan);
        }

        $customers = [
            [
                'external_customer_id' => 'CUST-001',
                'company_name' => 'PT Nusantara Digital',
                'billing_name' => 'Dewani Pratama',
                'billing_email' => 'billing@nusantara-digital.co.id',
                'tax_id_npwp' => '0123456789012345',
                'address' => 'Jakarta, Indonesia',
                'status' => 'active',
            ],
            [
                'external_customer_id' => 'CUST-002',
                'company_name' => 'PT Sinar Teknologi',
                'billing_name' => 'Rani Wijaya',
                'billing_email' => 'finance@sinar-tek.co.id',
                'tax_id_npwp' => '987654321098765',
                'address' => 'Bandung, Indonesia',
                'status' => 'active',
            ],
            [
                'external_customer_id' => 'CUST-003',
                'company_name' => 'CV Data Nusantara',
                'billing_name' => 'Andi Putra',
                'billing_email' => 'admin@dan.co.id',
                'tax_id_npwp' => null,
                'address' => 'Surabaya, Indonesia',
                'status' => 'active',
            ],
        ];

        foreach ($customers as $customer) {
            Customer::updateOrCreate(
                ['external_customer_id' => $customer['external_customer_id']],
                $customer
            );
        }

        $subscriptions = [
            ['customer' => 'CUST-001', 'plan' => 'COLOC-1U', 'quantity' => 1, 'unit_price_idr' => 1500000, 'billing_day' => 5, 'next_billing_date' => '2027-01-05'],
            ['customer' => 'CUST-002', 'plan' => 'DEDICATED-2X', 'quantity' => 2, 'unit_price_idr' => 2000000, 'billing_day' => 12, 'next_billing_date' => '2027-01-12'],
            ['customer' => 'CUST-003', 'plan' => 'CLOUD-VPS', 'quantity' => 1, 'unit_price_idr' => 750000, 'billing_day' => 20, 'next_billing_date' => '2027-01-20'],
        ];

        foreach ($subscriptions as $sub) {
            $customer = Customer::where('external_customer_id', $sub['customer'])->firstOrFail();
            $plan = ServicePlan::where('code', $sub['plan'])->firstOrFail();

            $existing = Subscription::query()
                ->where('customer_id', $customer->id)
                ->where('service_plan_id', $plan->id)
                ->first();

            $payload = [
                'quantity' => $sub['quantity'],
                'unit_price_idr' => $sub['unit_price_idr'],
                'billing_day' => $sub['billing_day'],
                'next_billing_date' => $sub['next_billing_date'],
                'status' => 'active',
                'description' => $plan->name,
            ];

            if ($existing) {
                $existing->update($payload);
            } else {
                Subscription::create([
                    'customer_id' => $customer->id,
                    'service_plan_id' => $plan->id,
                    ...$payload,
                ]);
            }
        }

        if (Invoice::where('notes', 'DEMO-2026-12')->exists()) {
            return;
        }

        $invoiceService = app(InvoiceService::class);
        $paymentService = app(PaymentService::class);

        $customerA = Customer::where('external_customer_id', 'CUST-001')->firstOrFail();
        $invoiceA = $invoiceService->createInvoice(
            customer: $customerA,
            items: [
                [
                    'description' => 'Colocation 1U - Desember 2026',
                    'quantity' => 1,
                    'unit_price_idr' => 1500000,
                    'period_start' => '2026-12-01',
                    'period_end' => '2026-12-31',
                ],
                [
                    'description' => 'Cloud VPS - Desember 2026',
                    'quantity' => 1,
                    'unit_price_idr' => 750000,
                    'period_start' => '2026-12-01',
                    'period_end' => '2026-12-31',
                ],
            ],
            actor: $actor,
            dueDate: '2026-12-15',
            notes: 'DEMO-2026-12'
        );

        $paymentService->recordPayment(
            invoice: $invoiceA,
            amountIdr: $invoiceA->total_idr,
            paymentMethod: 'bank_transfer',
            actor: $actor,
            referenceNumber: 'DEMO-2026-12-PAY',
            paidAt: '2026-12-10 10:00:00',
            notes: 'Pembayaran demo'
        );

        $customerB = Customer::where('external_customer_id', 'CUST-002')->firstOrFail();
        $subscriptionB = Subscription::query()
            ->where('customer_id', $customerB->id)
            ->whereHas('servicePlan', fn ($query) => $query->where('code', 'DEDICATED-2X'))
            ->firstOrFail();

        $invoiceB = $invoiceService->createInvoice(
            customer: $customerB,
            items: [
                [
                    'description' => 'Dedicated Server 2X - Desember 2026',
                    'quantity' => $subscriptionB->quantity,
                    'unit_price_idr' => $subscriptionB->unit_price_idr,
                    'subscription_id' => $subscriptionB->id,
                    'period_start' => '2026-12-01',
                    'period_end' => '2026-12-31',
                ],
            ],
            actor: $actor,
            dueDate: '2026-12-10',
            notes: 'DEMO-2026-12'
        );

        $invoiceService->transitionStatus($invoiceB, 'overdue', $actor, '127.0.0.1');
    }
}