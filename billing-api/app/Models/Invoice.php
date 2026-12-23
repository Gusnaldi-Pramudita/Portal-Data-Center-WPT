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

    public const SYNC_DISABLED = 'disabled';
    public const SYNC_PENDING = 'pending';
    public const SYNC_SYNCING = 'syncing';
    public const SYNC_SYNCED = 'synced';
    public const SYNC_FAILED = 'failed';

    protected $fillable = [
        'invoice_number',
        'customer_id',
        'currency',
        'subtotal_idr',
        'discount_idr',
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
        'remote_disk',
        'remote_path',
        'remote_sync_status',
        'remote_sync_attempts',
        'remote_synced_at',
        'remote_sync_error',
        'created_by',
        'notes',
    ];

    protected $casts = [
        'subtotal_idr' => 'integer',
        'discount_idr' => 'integer',
        'tax_rate_percent' => 'integer',
        'tax_idr' => 'integer',
        'total_idr' => 'integer',
        'paid_idr' => 'integer',
        'remote_sync_attempts' => 'integer',
        'issued_at' => 'datetime',
        'due_date' => 'date',
        'paid_at' => 'datetime',
        'remote_synced_at' => 'datetime',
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
