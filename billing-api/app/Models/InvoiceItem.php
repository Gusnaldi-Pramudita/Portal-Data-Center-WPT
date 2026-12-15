<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class InvoiceItem extends Model
{
    protected $fillable = [
        'invoice_id',
        'subscription_id',
        'description',
        'quantity',
        'unit_price_idr',
        'line_total_idr',
        'period_start',
        'period_end',
    ];

    protected $casts = [
        'quantity' => 'integer',
        'unit_price_idr' => 'integer',
        'line_total_idr' => 'integer',
        'period_start' => 'date',
        'period_end' => 'date',
    ];

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(Invoice::class);
    }

    public function subscription(): BelongsTo
    {
        return $this->belongsTo(Subscription::class);
    }
}
