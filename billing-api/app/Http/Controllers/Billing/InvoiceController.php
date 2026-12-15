<?php

namespace App\Http\Controllers\Billing;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\Invoice;
use App\Models\RoleMapping;
use App\Services\EmailDeliveryService;
use App\Services\InvoicePdfService;
use App\Services\InvoiceService;
use App\Services\NextcloudWebDavService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use InvalidArgumentException;
use RuntimeException;
use Symfony\Component\HttpFoundation\StreamedResponse;

class InvoiceController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Invoice::class);

        $mapping = $request->user()->roleMapping;
        $query = Invoice::query()
            ->with(['customer', 'items'])
            ->latest('id');

        if ($mapping && $mapping->role === RoleMapping::ROLE_CLIENT) {
            $query->where('customer_id', $mapping->customer_id);
        }

        return response()->json(['data' => $query->get()]);
    }

    public function store(Request $request, InvoiceService $invoiceService): JsonResponse
    {
        $this->authorize('create', Invoice::class);

        $validated = $request->validate([
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'due_date' => ['nullable', 'date_format:Y-m-d'],
            'tax_rate_percent' => ['nullable', 'integer', 'min:0', 'max:100'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.description' => ['required', 'string', 'max:240'],
            'items.*.quantity' => ['required', 'integer', 'min:1'],
            'items.*.unit_price_idr' => ['required', 'integer', 'min:1'],
            'items.*.subscription_id' => ['nullable', 'integer', 'exists:subscriptions,id'],
            'items.*.period_start' => ['nullable', 'date_format:Y-m-d'],
            'items.*.period_end' => ['nullable', 'date_format:Y-m-d'],
        ]);

        $customer = Customer::findOrFail($validated['customer_id']);

        try {
            $invoice = $invoiceService->createInvoice(
                customer: $customer,
                items: $validated['items'],
                actor: $request->user(),
                dueDate: $validated['due_date'] ?? null,
                taxRatePercent: $validated['tax_rate_percent'] ?? null,
                notes: $validated['notes'] ?? null,
                generatePdf: true,
                ipAddress: $request->ip(),
            );
        } catch (InvalidArgumentException $exception) {
            return response()->json(['error' => $exception->getMessage()], 422);
        } catch (RuntimeException $exception) {
            return response()->json(['error' => $exception->getMessage()], 409);
        }

        return response()->json(['data' => $invoice], 201);
    }

    public function show(Invoice $invoice): JsonResponse
    {
        $this->authorize('view', $invoice);

        return response()->json(['data' => $invoice->load(['customer', 'items', 'payments', 'emailDeliveries'])]);
    }

    public function downloadPdf(
        Invoice $invoice,
        InvoicePdfService $pdfService,
        NextcloudWebDavService $nextcloud
    ): StreamedResponse {
        $this->authorize('downloadPdf', $invoice);

        $diskName = $invoice->pdf_disk ?: (string) config('billing.pdf_disk', 'billing_pdfs');
        $disk = Storage::disk($diskName);

        if ($invoice->pdf_path && $disk->exists($invoice->pdf_path)) {
            return $disk->download($invoice->pdf_path, "{$invoice->invoice_number}.pdf");
        }

        if ($invoice->remote_sync_status === Invoice::SYNC_SYNCED && $nextcloud->isEnabled()) {
            $binary = $nextcloud->downloadAndVerify($invoice);

            return response()->streamDownload(
                static function () use ($binary): void {
                    echo $binary;
                },
                "{$invoice->invoice_number}.pdf",
                ['Content-Type' => 'application/pdf']
            );
        }

        $pdfService->generateAndStore($invoice);
        $invoice->refresh();

        return $disk->download($invoice->pdf_path, "{$invoice->invoice_number}.pdf");
    }

    public function sendEmail(Request $request, Invoice $invoice, EmailDeliveryService $emailService): JsonResponse
    {
        $this->authorize('queueEmail', $invoice);

        $validated = $request->validate([
            'email_type' => ['nullable', 'in:invoice_issued,payment_receipt,reminder_h3,reminder_due,reminder_overdue'],
            'idempotency_key' => ['nullable', 'string', 'max:120'],
        ]);

        $delivery = $emailService->queueInvoiceEmail(
            invoice: $invoice,
            emailType: $validated['email_type'] ?? 'invoice_issued',
            idempotencyKey: $validated['idempotency_key'] ?? null,
            actor: $request->user(),
            ipAddress: $request->ip(),
        );

        return response()->json(['data' => $delivery], 202);
    }
}
