<?php

namespace App\Http\Controllers\Billing;

use App\Http\Controllers\Controller;
use App\Models\Invoice;
use App\Services\PaymentService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;
use RuntimeException;

class PaymentController extends Controller
{
    public function store(Request $request, Invoice $invoice, PaymentService $paymentService): JsonResponse
    {
        $this->authorize('recordPayment', $invoice);

        $validated = $request->validate([
            'amount_idr' => ['required', 'integer', 'min:1'],
            'payment_method' => ['required', 'string', 'in:bank_transfer,virtual_account,manual'],
            'reference_number' => ['nullable', 'string', 'max:100'],
            'paid_at' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        try {
            $payment = $paymentService->recordPayment(
                invoice: $invoice,
                amountIdr: (int) $validated['amount_idr'],
                paymentMethod: $validated['payment_method'],
                actor: $request->user(),
                referenceNumber: $validated['reference_number'] ?? null,
                paidAt: $validated['paid_at'] ?? null,
                notes: $validated['notes'] ?? null,
                refreshPdf: true,
                ipAddress: $request->ip(),
            );
        } catch (InvalidArgumentException|RuntimeException $exception) {
            return response()->json(['error' => $exception->getMessage()], 422);
        }

        return response()->json([
            'data' => $payment,
            'invoice' => $invoice->fresh(['items', 'payments']),
        ], 201);
    }
}
