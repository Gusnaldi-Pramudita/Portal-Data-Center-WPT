<?php

namespace App\Services;

use App\Models\BillingAuditLog;
use App\Models\User;

class AuditLogger
{
    public function log(
        string $event,
        string $auditableType,
        int $auditableId,
        ?User $actor = null,
        ?array $oldValues = null,
        ?array $newValues = null,
        ?string $ipAddress = null
    ): BillingAuditLog {
        return BillingAuditLog::create([
            'actor_user_id' => $actor?->id,
            'actor_role' => $actor?->billingRole(),
            'event' => $event,
            'auditable_type' => $auditableType,
            'auditable_id' => $auditableId,
            'old_values' => $oldValues,
            'new_values' => $newValues,
            'ip_address' => $ipAddress,
            'created_at' => now(),
        ]);
    }
}
