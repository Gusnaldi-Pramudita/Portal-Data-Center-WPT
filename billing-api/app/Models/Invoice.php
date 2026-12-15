<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Invoice extends Model
{
    public const STATUS_DRAFT = 'draft';
    public const STATUS_ISSUED = 'issued';
    public const STATUS_PARTIALLY_PAID = 'partially_paid';
    public const STATUS_PAID = 'paid';
    public const STATUS_OVERDUE = 'overdue';
    public const STATUS_VOID = 'void';

    protected $fillable = [
        'invoice_number',
        'customer_id',
        'currency',
        'subtotal_idr',
        'tax_rate_percent',
        'tax_idr',
        'total_idr',
        'paid_idr',
        'status',
        'issued_at',
        'due_date',
        'paid_at',
        'pdf_disk',
        'pdf_path',
        'pdf_sha256',
        'created_by',
        'notes',
    ];

    protected $casts = [
        'subtotal_idr' => 'integer',
        'tax_rate_percent' => 'integer',
        'tax_idr' => 'integer',
        'total_idr' => 'integer',
        'paid_idr' => 'integer',
        'issued_at' => 'datetime',
        'due_date' => 'date',
        'paid_at' => 'datetime',
    ];

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(InvoiceItem::class);
    }

    public function billingPeriods(): HasMany
    {
        return $this->hasMany(SubscriptionBillingPeriod::class);
    }

    public function payments(): HasMany
    {
        return $this->hasMany(Payment::class);
    }

    public function emailDeliveries(): HasMany
    {
        return $this->hasMany(EmailDelivery::class);
    }

    public function outstandingIdr(): int
    {
        return max(0, $this->total_idr - $this->paid_idr);
    }
}
