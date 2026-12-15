<?php

namespace App\Services;

use App\Models\Invoice;
use App\Models\Payment;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use RuntimeException;

class PaymentService
{
    public function __construct(
        private readonly InvoicePdfService $pdfService,
        private readonly AuditLogger $auditLogger,
    ) {}

    public function recordPayment(
        Invoice $invoice,
        int $amountIdr,
        string $paymentMethod,
        ?User $actor = null,
        ?string $referenceNumber = null,
        ?string $paidAt = null,
        ?string $notes = null,
        bool $refreshPdf = true,
        ?string $ipAddress = null
    ): Payment {
        if ($amountIdr <= 0) {
            throw new InvalidArgumentException('Payment amount must be a positive integer.');
        }

        $payment = DB::transaction(function () use (
            $invoice,
            $amountIdr,
            $paymentMethod,
            $actor,
            $referenceNumber,
            $paidAt,
            $notes,
            $ipAddress
        ): Payment {
            $lockedInvoice = Invoice::query()
                ->where('id', $invoice->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($lockedInvoice->status === Invoice::STATUS_VOID) {
                throw new RuntimeException('Cannot record payment for a voided invoice.');
            }

            $outstanding = $lockedInvoice->outstandingIdr();
            if ($amountIdr > $outstanding) {
                throw new InvalidArgumentException('Payment amount exceeds remaining invoice balance.');
            }

            $previousStatus = $lockedInvoice->status;
            $previousPaidIdr = $lockedInvoice->paid_idr;

            $payment = Payment::create([
                'invoice_id' => $lockedInvoice->id,
                'customer_id' => $lockedInvoice->customer_id,
                'amount_idr' => $amountIdr,
                'payment_method' => $paymentMethod,
                'reference_number' => $referenceNumber,
                'paid_at' => $paidAt ? now()->parse($paidAt) : now(),
                'recorded_by' => $actor?->id,
                'status' => Payment::STATUS_VERIFIED,
                'notes' => $notes,
            ]);

            $newPaidIdr = $previousPaidIdr + $amountIdr;
            $newStatus = $newPaidIdr >= $lockedInvoice->total_idr
                ? Invoice::STATUS_PAID
                : Invoice::STATUS_PARTIALLY_PAID;

            $lockedInvoice->forceFill([
                'paid_idr' => $newPaidIdr,
                'status' => $newStatus,
                'paid_at' => $newStatus === Invoice::STATUS_PAID ? $payment->paid_at : null,
            ])->save();

            $this->auditLogger->log(
                'payment.recorded',
                'invoice',
                $lockedInvoice->id,
                $actor,
                [
                    'status' => $previousStatus,
                    'paid_idr' => $previousPaidIdr,
                ],
                [
                    'payment_id' => $payment->id,
                    'amount_idr' => $amountIdr,
                    'status' => $newStatus,
                    'paid_idr' => $newPaidIdr,
                ],
                $ipAddress
            );

            return $payment;
        });

        if ($refreshPdf) {
            $this->pdfService->generateAndStore($invoice->fresh());
        }

        return $payment;
    }
}
