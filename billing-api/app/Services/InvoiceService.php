<?php

namespace App\Services;

use App\Models\Customer;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Subscription;
use App\Models\SubscriptionBillingPeriod;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use RuntimeException;

class InvoiceService
{
    public function __construct(
        private readonly InvoiceNumberService $numberService,
        private readonly InvoicePdfService $pdfService,
        private readonly AuditLogger $auditLogger,
    ) {}

    /**
     * @param array<int, array{
     *   description: string,
     *   quantity: int,
     *   unit_price_idr: int,
     *   subscription_id?: int|null,
     *   period_start?: string|null,
     *   period_end?: string|null
     * }> $items
     */
    public function createInvoice(
        Customer $customer,
        array $items,
        ?User $actor = null,
        ?string $dueDate = null,
        ?int $taxRatePercent = null,
        ?string $notes = null,
        bool $generatePdf = true,
        ?string $ipAddress = null,
        int $discountIdr = 0,
        string $status = Invoice::STATUS_ISSUED
    ): Invoice {
        if (count($items) === 0) {
            throw new InvalidArgumentException('Invoice must contain at least one service item.');
        }
        if ($discountIdr < 0) {
            throw new InvalidArgumentException('Discount must be a non-negative integer.');
        }
        if (! in_array($status, [Invoice::STATUS_DRAFT, Invoice::STATUS_ISSUED], true)) {
            throw new InvalidArgumentException('Initial invoice status must be draft or issued.');
        }

        $effectiveTaxRate = $taxRatePercent ?? (int) config('billing.tax_rate_percent', 11);
        if ($effectiveTaxRate < 0 || $effectiveTaxRate > 100) {
            throw new InvalidArgumentException('Tax rate percentage must be between 0 and 100.');
        }

        $issuedAt = CarbonImmutable::now();
        $effectiveDueDate = $dueDate
            ? CarbonImmutable::parse($dueDate)->toDateString()
            : $issuedAt->addDays((int) config('billing.default_due_days', 14))->toDateString();

        $invoice = DB::transaction(function () use (
            $customer,
            $items,
            $actor,
            $effectiveTaxRate,
            $issuedAt,
            $effectiveDueDate,
            $notes,
            $ipAddress,
            $discountIdr,
            $status
        ): Invoice {
            $subtotalIdr = 0;
            $preparedItems = [];

            foreach ($items as $item) {
                $quantity = (int) ($item['quantity'] ?? 1);
                $unitPriceIdr = (int) ($item['unit_price_idr'] ?? 0);
                if ($quantity <= 0 || $unitPriceIdr <= 0) {
                    throw new InvalidArgumentException('Invoice item quantity and unit price must be positive integers.');
                }

                $lineTotalIdr = $quantity * $unitPriceIdr;
                $subtotalIdr += $lineTotalIdr;

                $subscriptionId = isset($item['subscription_id']) ? (int) $item['subscription_id'] : null;
                $periodStart = $item['period_start'] ?? null;
                $periodEnd = $item['period_end'] ?? null;

                if ($subscriptionId !== null) {
                    if (! $periodStart || ! $periodEnd) {
                        throw new InvalidArgumentException('Subscription invoice items require period_start and period_end.');
                    }

                    $belongsToCustomer = Subscription::query()
                        ->where('id', $subscriptionId)
                        ->where('customer_id', $customer->id)
                        ->exists();

                    if (! $belongsToCustomer) {
                        throw new InvalidArgumentException('Subscription does not belong to the target customer.');
                    }

                    $alreadyBilled = SubscriptionBillingPeriod::query()
                        ->where('subscription_id', $subscriptionId)
                        ->whereDate('period_start', $periodStart)
                        ->whereDate('period_end', $periodEnd)
                        ->exists();

                    if ($alreadyBilled) {
                        throw new RuntimeException('Duplicate recurring invoice for subscription and billing period.');
                    }
                }

                $preparedItems[] = [
                    'subscription_id' => $subscriptionId,
                    'description' => trim((string) $item['description']),
                    'quantity' => $quantity,
                    'unit_price_idr' => $unitPriceIdr,
                    'line_total_idr' => $lineTotalIdr,
                    'period_start' => $periodStart,
                    'period_end' => $periodEnd,
                ];
            }

            if ($discountIdr > $subtotalIdr) {
                throw new InvalidArgumentException('Discount cannot exceed invoice subtotal.');
            }

            $taxableAmount = $subtotalIdr - $discountIdr;
            $taxIdr = (int) round(($taxableAmount * $effectiveTaxRate) / 100);
            $totalIdr = $taxableAmount + $taxIdr;
            $invoiceNumber = $this->numberService->generateNextNumber((int) $issuedAt->format('Y'));

            $invoice = Invoice::create([
                'invoice_number' => $invoiceNumber,
                'customer_id' => $customer->id,
                'currency' => (string) config('billing.currency', 'IDR'),
                'subtotal_idr' => $subtotalIdr,
                'discount_idr' => $discountIdr,
                'tax_rate_percent' => $effectiveTaxRate,
                'tax_idr' => $taxIdr,
                'total_idr' => $totalIdr,
                'paid_idr' => 0,
                'status' => $status,
                'issued_at' => $status === Invoice::STATUS_ISSUED ? $issuedAt : null,
                'due_date' => $effectiveDueDate,
                'created_by' => $actor?->id,
                'notes' => $notes,
            ]);

            foreach ($preparedItems as $prepared) {
                InvoiceItem::create([
                    'invoice_id' => $invoice->id,
                    ...$prepared,
                ]);

                if ($prepared['subscription_id'] !== null) {
                    SubscriptionBillingPeriod::create([
                        'subscription_id' => $prepared['subscription_id'],
                        'invoice_id' => $invoice->id,
                        'period_start' => $prepared['period_start'],
                        'period_end' => $prepared['period_end'],
                    ]);
                }
            }

            $this->auditLogger->log(
                $status === Invoice::STATUS_DRAFT ? 'invoice.draft_created' : 'invoice.issued',
                'invoice',
                $invoice->id,
                $actor,
                null,
                [
                    'invoice_number' => $invoice->invoice_number,
                    'customer_id' => $invoice->customer_id,
                    'subtotal_idr' => $invoice->subtotal_idr,
                    'discount_idr' => $invoice->discount_idr,
                    'tax_idr' => $invoice->tax_idr,
                    'total_idr' => $invoice->total_idr,
                    'status' => $invoice->status,
                    'item_count' => count($preparedItems),
                ],
                $ipAddress
            );

            return $invoice->fresh(['customer', 'items']);
        });

        if ($generatePdf && $invoice->status === Invoice::STATUS_ISSUED) {
            $this->pdfService->generateAndStore($invoice);
        }

        return $invoice->fresh(['customer', 'items']);
    }

    public function transitionStatus(
        Invoice $invoice,
        string $newStatus,
        ?User $actor = null,
        ?string $ipAddress = null
    ): Invoice {
        $allowed = [
            Invoice::STATUS_DRAFT => [Invoice::STATUS_ISSUED, Invoice::STATUS_VOID],
            Invoice::STATUS_ISSUED => [Invoice::STATUS_OVERDUE, Invoice::STATUS_VOID],
            Invoice::STATUS_OVERDUE => [Invoice::STATUS_VOID],
            Invoice::STATUS_PARTIALLY_PAID => [Invoice::STATUS_OVERDUE],
        ];

        $updated = DB::transaction(function () use ($invoice, $newStatus, $actor, $ipAddress, $allowed): Invoice {
            $locked = Invoice::query()->where('id', $invoice->id)->lockForUpdate()->firstOrFail();
            $previousStatus = $locked->status;

            if ($previousStatus === $newStatus) {
                return $locked;
            }

            $validTargets = $allowed[$previousStatus] ?? [];
            if (! in_array($newStatus, $validTargets, true)) {
                throw new InvalidArgumentException("Invalid invoice status transition from {$previousStatus} to {$newStatus}.");
            }

            $locked->forceFill([
                'status' => $newStatus,
                'issued_at' => $newStatus === Invoice::STATUS_ISSUED && ! $locked->issued_at ? now() : $locked->issued_at,
            ])->save();

            $this->auditLogger->log(
                'invoice.status_changed',
                'invoice',
                $locked->id,
                $actor,
                ['status' => $previousStatus],
                ['status' => $newStatus],
                $ipAddress
            );

            return $locked->fresh(['customer', 'items', 'payments']);
        });

        if ($updated->status === Invoice::STATUS_ISSUED || $updated->status === Invoice::STATUS_VOID) {
            $this->pdfService->generateAndStore($updated);
        }

        return $updated->fresh(['customer', 'items', 'payments']);
    }
}
