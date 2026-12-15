<?php

namespace App\Jobs;

use App\Mail\InvoiceNotificationMail;
use App\Models\EmailDelivery;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Mailer\Exception\TransportExceptionInterface;
use Throwable;

class SendInvoiceEmailJob implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public function __construct(
        public readonly int $emailDeliveryId,
    ) {}

    public function handle(): void
    {
        $delivery = DB::transaction(function (): ?EmailDelivery {
            $locked = EmailDelivery::query()
                ->where('id', $this->emailDeliveryId)
                ->lockForUpdate()
                ->first();

            if (! $locked || ! $locked->isSafeToDispatch()) {
                return null;
            }

            $locked->forceFill([
                'status' => EmailDelivery::STATUS_SENDING,
                'attempts' => $locked->attempts + 1,
                'last_attempt_at' => now(),
            ])->save();

            return $locked->load('invoice.customer');
        });

        if (! $delivery || ! $delivery->invoice) {
            return;
        }

        try {
            $sentMessage = Mail::to($delivery->recipient_email)
                ->send(new InvoiceNotificationMail($delivery->invoice, $delivery->email_type));

            $messageId = is_object($sentMessage) && method_exists($sentMessage, 'getMessageId')
                ? $sentMessage->getMessageId()
                : null;

            $delivery->forceFill([
                'status' => EmailDelivery::STATUS_SENT,
                'provider_message_id' => $messageId,
                'last_error_code' => null,
                'sent_at' => now(),
            ])->save();
        } catch (TransportExceptionInterface $exception) {
            // Transport error / timeout may have occurred after SMTP handoff;
            // mark as unknown so automated retries never blindly duplicate emails.
            $delivery->forceFill([
                'status' => EmailDelivery::STATUS_UNKNOWN,
                'last_error_code' => 'smtp_transport_uncertain',
            ])->save();
        } catch (Throwable $exception) {
            $delivery->forceFill([
                'status' => EmailDelivery::STATUS_FAILED,
                'last_error_code' => 'mail_render_or_config_error',
            ])->save();

            throw $exception;
        }
    }
}
