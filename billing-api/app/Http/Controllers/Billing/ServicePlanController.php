<?php

namespace App\Http\Controllers\Billing;

use App\Http\Controllers\Controller;
use App\Models\ServicePlan;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class ServicePlanController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $this->authorize('viewAny', ServicePlan::class);

        $query = ServicePlan::query()->orderBy('category')->orderBy('name');
        if ($request->filled('category')) {
            $query->where('category', $request->string('category'));
        }
        if ($request->boolean('active_only')) {
            $query->where('is_active', true);
        }

        return response()->json(['data' => $query->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->authorize('create', ServicePlan::class);

        $validated = $request->validate([
            'code' => ['required', 'string', 'max:64', 'unique:service_plans,code'],
            'category' => ['required', 'string', Rule::in(ServicePlan::CATEGORIES)],
            'name' => ['required', 'string', 'max:180'],
            'description' => ['nullable', 'string', 'max:1000'],
            'billing_cycle' => ['required', 'in:monthly,quarterly,annual,one_time'],
            'unit_label' => ['nullable', 'string', 'max:32'],
            'base_price_idr' => ['required', 'integer', 'min:1'],
            'is_active' => ['nullable', 'boolean'],
        ]);

        $plan = ServicePlan::create([
            ...$validated,
            'unit_label' => $validated['unit_label'] ?? 'unit',
            'is_active' => $validated['is_active'] ?? true,
        ]);

        return response()->json(['data' => $plan], 201);
    }

    public function update(Request $request, ServicePlan $servicePlan): JsonResponse
    {
        $this->authorize('update', $servicePlan);

        $validated = $request->validate([
            'category' => ['sometimes', 'string', Rule::in(ServicePlan::CATEGORIES)],
            'name' => ['sometimes', 'string', 'max:180'],
            'description' => ['nullable', 'string', 'max:1000'],
            'billing_cycle' => ['sometimes', 'in:monthly,quarterly,annual,one_time'],
            'unit_label' => ['sometimes', 'string', 'max:32'],
            'base_price_idr' => ['sometimes', 'integer', 'min:1'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $servicePlan->update($validated);

        return response()->json(['data' => $servicePlan->fresh()]);
    }
}
