<?php

namespace App\Policies;

use App\Models\ServicePlan;
use App\Models\User;

class ServicePlanPolicy
{
    public function viewAny(User $user): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->is_active;
    }

    public function create(User $user): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->isInternalBillingRole();
    }

    public function update(User $user, ServicePlan $plan): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->isInternalBillingRole();
    }
}
