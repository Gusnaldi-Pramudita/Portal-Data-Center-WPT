<?php

namespace App\Policies;

use App\Models\Payment;
use App\Models\RoleMapping;
use App\Models\User;

class PaymentPolicy
{
    public function view(User $user, Payment $payment): bool
    {
        $mapping = $user->roleMapping;
        if (! $mapping || ! $mapping->is_active) {
            return false;
        }

        if ($mapping->isInternalBillingRole()) {
            return true;
        }

        return $mapping->role === RoleMapping::ROLE_CLIENT
            && (int) $mapping->customer_id === (int) $payment->customer_id;
    }

    public function create(User $user): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->isInternalBillingRole();
    }
}
