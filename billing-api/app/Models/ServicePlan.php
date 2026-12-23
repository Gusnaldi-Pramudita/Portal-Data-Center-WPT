<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ServicePlan extends Model
{
    public const CATEGORIES = [
        'colocation',
        'dedicated_server',
        'cloud_vps',
        'bandwidth',
        'addon',
    ];

    protected $fillable = [
        'code',
        'category',
        'name',
        'description',
        'billing_cycle',
        'unit_label',
        'base_price_idr',
        'is_active',
    ];

    protected $casts = [
        'base_price_idr' => 'integer',
        'is_active' => 'boolean',
    ];

    public function subscriptions(): HasMany
    {
        return $this->hasMany(Subscription::class);
    }
}
