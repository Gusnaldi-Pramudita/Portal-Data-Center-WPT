<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Subscription extends Model
{
    protected $fillable = [
        'customer_id',
        'service_plan_id',
        'external_server_id',
        'description',
        'quantity',
        'unit_price_idr',
        'billing_day',
        'next_billing_date',
        'status',
    ];

    protected $casts = [
        'quantity' => 'integer',
        'unit_price_idr' => 'integer',
        'billing_day' => 'integer',
        'next_billing_date' => 'date',
    ];

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function servicePlan(): BelongsTo
    {
        return $this->belongsTo(ServicePlan::class);
    }

    public function billingPeriods(): HasMany
    {
        return $this->hasMany(SubscriptionBillingPeriod::class);
    }
}
