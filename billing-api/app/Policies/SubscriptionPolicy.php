<?php

namespace App\Policies;

use App\Models\RoleMapping;
use App\Models\Subscription;
use App\Models\User;

class SubscriptionPolicy
{
    public function viewAny(User $user): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->is_active;
    }

    public function view(User $user, Subscription $subscription): bool
    {
        $mapping = $user->roleMapping;
        if (! $mapping || ! $mapping->is_active) {
            return false;
        }

        if ($mapping->isInternalBillingRole()) {
            return true;
        }

        return $mapping->role === RoleMapping::ROLE_CLIENT
            && (int) $mapping->customer_id === (int) $subscription->customer_id;
    }

    public function create(User $user): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->isInternalBillingRole();
    }

    public function update(User $user, Subscription $subscription): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->isInternalBillingRole();
    }
}
