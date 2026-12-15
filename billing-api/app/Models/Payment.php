<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Payment extends Model
{
    public const STATUS_VERIFIED = 'verified';
    public const STATUS_REVERSED = 'reversed';

    protected $fillable = [
        'invoice_id',
        'customer_id',
        'amount_idr',
        'payment_method',
        'reference_number',
        'paid_at',
        'recorded_by',
        'status',
        'notes',
    ];

    protected $casts = [
        'amount_idr' => 'integer',
        'paid_at' => 'datetime',
    ];

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(Invoice::class);
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }
}
