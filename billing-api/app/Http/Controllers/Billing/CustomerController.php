<?php

namespace App\Http\Controllers\Billing;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CustomerController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Customer::class);

        $query = Customer::query()
            ->with('contacts')
            ->withCount(['subscriptions', 'invoices'])
            ->orderBy('company_name');

        if ($request->filled('q')) {
            $term = '%' . trim((string) $request->input('q')) . '%';
            $query->where(function ($sub) use ($term): void {
                $sub->where('company_name', 'like', $term)
                    ->orWhere('billing_name', 'like', $term)
                    ->orWhere('billing_email', 'like', $term);
            });
        }

        if ($request->filled('status')) {
            $query->where('status', $request->string('status'));
        }

        return response()->json(['data' => $query->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorize('create', Customer::class);

        $validated = $request->validate([
            'external_customer_id' => ['nullable', 'string', 'max:64', 'unique:customers,external_customer_id'],
            'company_name' => ['required', 'string', 'max:180'],
            'billing_name' => ['required', 'string', 'max:180'],
            'billing_email' => ['required', 'email', 'max:255'],
            'tax_id_npwp' => ['nullable', 'string', 'max:64'],
            'address' => ['nullable', 'string', 'max:1000'],
            'status' => ['nullable', 'in:active,suspended,pending'],
        ]);

        $customer = Customer::create([
            ...$validated,
            'status' => $validated['status'] ?? 'active',
        ]);

        return response()->json(['data' => $customer], 201);
    }

    public function show(Customer $customer): JsonResponse
    {
        $this->authorize('view', $customer);

        return response()->json(['data' => $customer->load(['contacts', 'subscriptions.servicePlan'])]);
    }

    public function update(Request $request, Customer $customer): JsonResponse
    {
        $this->authorize('update', $customer);

        $validated = $request->validate([
            'company_name' => ['sometimes', 'string', 'max:180'],
            'billing_name' => ['sometimes', 'string', 'max:180'],
            'billing_email' => ['sometimes', 'email', 'max:255'],
            'tax_id_npwp' => ['nullable', 'string', 'max:64'],
            'address' => ['nullable', 'string', 'max:1000'],
            'status' => ['sometimes', 'in:active,suspended,pending'],
        ]);

        $customer->update($validated);

        return response()->json(['data' => $customer->fresh()]);
    }
}
