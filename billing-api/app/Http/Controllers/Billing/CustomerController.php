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

        $customers = Customer::query()
            ->with('contacts')
            ->orderBy('company_name')
            ->get();

        return response()->json(['data' => $customers]);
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

        $customer = Customer::create($validated);

        return response()->json(['data' => $customer], 201);
    }

    public function show(Customer $customer): JsonResponse
    {
        $this->authorize('view', $customer);

        return response()->json(['data' => $customer->load(['contacts', 'subscriptions'])]);
    }
}
