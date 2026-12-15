<?php

namespace App\Policies;

use App\Models\Invoice;
use App\Models\RoleMapping;
use App\Models\User;

class InvoicePolicy
{
    public function viewAny(User $user): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->is_active;
    }

    public function view(User $user, Invoice $invoice): bool
    {
        $mapping = $user->roleMapping;
        if (! $mapping || ! $mapping->is_active) {
            return false;
        }

        if ($mapping->isInternalBillingRole()) {
            return true;
        }

        return $mapping->role === RoleMapping::ROLE_CLIENT
            && (int) $mapping->customer_id === (int) $invoice->customer_id;
    }

    public function create(User $user): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->isInternalBillingRole();
    }

    public function recordPayment(User $user, Invoice $invoice): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->isInternalBillingRole();
    }

    public function downloadPdf(User $user, Invoice $invoice): bool
    {
        return $this->view($user, $invoice);
    }

    public function queueEmail(User $user, Invoice $invoice): bool
    {
        $mapping = $user->roleMapping;

        return $mapping !== null && $mapping->isInternalBillingRole();
    }
}
