<?php

namespace App\Services;

use App\Models\Invoice;
use App\Models\InvoiceSequence;
use Illuminate\Support\Facades\DB;

class InvoiceNumberService
{
    public function generateNextNumber(?int $year = null): string
    {
        $targetYear = $year ?? (int) now()->format('Y');
        $prefix = (string) config('billing.invoice_prefix', 'INV');

        return DB::transaction(function () use ($targetYear, $prefix): string {
            $sequence = InvoiceSequence::query()
                ->where('year', $targetYear)
                ->lockForUpdate()
                ->first();

            if (! $sequence) {
                $sequence = InvoiceSequence::create([
                    'year' => $targetYear,
                    'last_number' => 0,
                ]);
                $sequence = InvoiceSequence::query()
                    ->where('year', $targetYear)
                    ->lockForUpdate()
                    ->firstOrFail();
            }

            do {
                $sequence->last_number += 1;
                $candidate = sprintf('%s-%04d-%06d', $prefix, $targetYear, $sequence->last_number);
            } while (Invoice::query()->where('invoice_number', $candidate)->exists());

            $sequence->save();

            return $candidate;
        });
    }
}
