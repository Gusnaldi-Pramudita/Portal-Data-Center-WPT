<?php

namespace App\Policies;

use App\Models\Customer;
use App\Models\RoleMapping;
use App\Models\User;

class CustomerPolicy
{
    public function viewAny(User $user): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->isInternalBillingRole();
    }

    public function view(User $user, Customer $customer): bool
    {
        $mapping = $user->roleMapping;
        if (! $mapping || ! $mapping->is_active) {
            return false;
        }

        if ($mapping->isInternalBillingRole()) {
            return true;
        }

        return $mapping->role === RoleMapping::ROLE_CLIENT
            && (int) $mapping->customer_id === (int) $customer->id;
    }

    public function create(User $user): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->isInternalBillingRole();
    }

    public function update(User $user, Customer $customer): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->isInternalBillingRole();
    }
}
