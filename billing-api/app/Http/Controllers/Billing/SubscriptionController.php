<?php

namespace App\Http\Controllers\Billing;

use App\Http\Controllers\Controller;
use App\Models\RoleMapping;
use App\Models\ServicePlan;
use App\Models\Subscription;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SubscriptionController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', Subscription::class);

        $mapping = $request->user()->roleMapping;
        $query = Subscription::query()
            ->with(['customer', 'servicePlan'])
            ->latest('id');

        if ($mapping && $mapping->role === RoleMapping::ROLE_CLIENT) {
            $query->where('customer_id', $mapping->customer_id);
        } elseif ($request->filled('customer_id')) {
            $query->where('customer_id', (int) $request->input('customer_id'));
        }

        if ($request->filled('status')) {
            $query->where('status', $request->string('status'));
        }

        return response()->json(['data' => $query->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorize('create', Subscription::class);

        $validated = $request->validate([
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'service_plan_id' => ['required', 'integer', 'exists:service_plans,id'],
            'external_server_id' => ['nullable', 'string', 'max:64'],
            'description' => ['nullable', 'string', 'max:240'],
            'quantity' => ['required', 'integer', 'min:1'],
            'unit_price_idr' => ['nullable', 'integer', 'min:1'],
            'billing_day' => ['required', 'integer', 'min:1', 'max:28'],
            'next_billing_date' => ['required', 'date_format:Y-m-d'],
            'status' => ['nullable', 'in:active,paused,cancelled'],
        ]);

        $plan = ServicePlan::findOrFail($validated['service_plan_id']);
        $subscription = Subscription::create([
            ...$validated,
            'description' => $validated['description'] ?? $plan->name,
            'unit_price_idr' => $validated['unit_price_idr'] ?? $plan->base_price_idr,
            'status' => $validated['status'] ?? 'active',
        ]);

        return response()->json(['data' => $subscription->load(['customer', 'servicePlan'])], 201);
    }

    public function update(Request $request, Subscription $subscription): JsonResponse
    {
        $this->authorize('update', $subscription);

        $validated = $request->validate([
            'description' => ['sometimes', 'string', 'max:240'],
            'quantity' => ['sometimes', 'integer', 'min:1'],
            'unit_price_idr' => ['sometimes', 'integer', 'min:1'],
            'billing_day' => ['sometimes', 'integer', 'min:1', 'max:28'],
            'next_billing_date' => ['sometimes', 'date_format:Y-m-d'],
            'status' => ['sometimes', 'in:active,paused,cancelled'],
        ]);

        $subscription->update($validated);

        return response()->json(['data' => $subscription->fresh(['customer', 'servicePlan'])]);
    }
}
