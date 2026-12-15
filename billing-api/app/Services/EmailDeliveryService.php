<?php

namespace App\Services;

use App\Jobs\SendInvoiceEmailJob;
use App\Models\EmailDelivery;
use App\Models\Invoice;
use App\Models\User;
use Illuminate\Support\Facades\DB;

class EmailDeliveryService
{
    public function __construct(
        private readonly AuditLogger $auditLogger,
    ) {}

    public function queueInvoiceEmail(
        Invoice $invoice,
        string $emailType = 'invoice_issued',
        ?string $idempotencyKey = null,
        ?User $actor = null,
        ?string $ipAddress = null
    ): EmailDelivery {
        $invoice->loadMissing('customer');
        $key = $idempotencyKey ?? sprintf('%d:%s:%s', $invoice->id, $emailType, now()->format('Y-m-d'));

        return DB::transaction(function () use ($invoice, $emailType, $key, $actor, $ipAddress): EmailDelivery {
            $existing = EmailDelivery::query()
                ->where('idempotency_key', $key)
                ->lockForUpdate()
                ->first();

            if ($existing) {
                if ($existing->status === EmailDelivery::STATUS_FAILED) {
                    $existing->forceFill(['status' => EmailDelivery::STATUS_QUEUED])->save();
                    SendInvoiceEmailJob::dispatch($existing->id);
                }

                return $existing;
            }

            $delivery = EmailDelivery::create([
                'invoice_id' => $invoice->id,
                'recipient_email' => $invoice->customer->billing_email,
                'email_type' => $emailType,
                'idempotency_key' => $key,
                'status' => EmailDelivery::STATUS_QUEUED,
                'attempts' => 0,
            ]);

            $this->auditLogger->log(
                'email.queued',
                'invoice',
                $invoice->id,
                $actor,
                null,
                [
                    'email_delivery_id' => $delivery->id,
                    'email_type' => $emailType,
                    'idempotency_key' => $key,
                ],
                $ipAddress
            );

            SendInvoiceEmailJob::dispatch($delivery->id);

            return $delivery;
        });
    }
}
