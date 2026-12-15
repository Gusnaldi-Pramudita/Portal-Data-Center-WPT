<?php

namespace App\Mail;

use App\Models\Invoice;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Attachment;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Storage;

class InvoiceNotificationMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public readonly Invoice $invoice,
        public readonly string $emailType = 'invoice_issued',
    ) {}

    public function envelope(): Envelope
    {
        $prefix = match ($this->emailType) {
            'payment_receipt' => 'Bukti Pembayaran Invoice',
            'reminder_h3', 'reminder_due', 'reminder_overdue' => 'Pengingat Tagihan Invoice',
            default => 'Invoice Data Center WPT',
        };

        return new Envelope(
            subject: "{$prefix} · {$this->invoice->invoice_number}",
        );
    }

    public function content(): Content
    {
        return new Content(
            text: 'emails.invoice-notification',
        );
    }

    public function attachments(): array
    {
        if (! $this->invoice->pdf_disk || ! $this->invoice->pdf_path) {
            return [];
        }

        $disk = Storage::disk($this->invoice->pdf_disk);
        if (! $disk->exists($this->invoice->pdf_path)) {
            return [];
        }

        return [
            Attachment::fromStorageDisk($this->invoice->pdf_disk, $this->invoice->pdf_path)
                ->as("{$this->invoice->invoice_number}.pdf")
                ->withMime('application/pdf'),
        ];
    }
}
