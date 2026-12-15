<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class EmailDelivery extends Model
{
    public const STATUS_QUEUED = 'queued';
    public const STATUS_SENDING = 'sending';
    public const STATUS_SENT = 'sent';
    public const STATUS_FAILED = 'failed';
    public const STATUS_UNKNOWN = 'unknown';

    protected $fillable = [
        'invoice_id',
        'recipient_email',
        'email_type',
        'idempotency_key',
        'status',
        'attempts',
        'provider_message_id',
        'last_error_code',
        'last_attempt_at',
        'sent_at',
    ];

    protected $casts = [
        'attempts' => 'integer',
        'last_attempt_at' => 'datetime',
        'sent_at' => 'datetime',
    ];

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(Invoice::class);
    }

    public function isSafeToDispatch(): bool
    {
        return in_array($this->status, [self::STATUS_QUEUED, self::STATUS_FAILED], true);
    }
}
