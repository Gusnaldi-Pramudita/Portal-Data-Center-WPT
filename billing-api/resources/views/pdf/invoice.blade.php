<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="utf-8">
    <title>{{ $invoice->invoice_number }}</title>
    <style>
        body { font-family: DejaVu Sans, sans-serif; font-size: 11px; color: #172d43; margin: 28px; }
        .header { border-bottom: 2px solid #172d43; padding-bottom: 12px; margin-bottom: 18px; }
        .letterhead { border-bottom: 2px solid #172d43; padding-bottom: 10px; margin-bottom: 16px; }
        .lh-table { width: 100%; border-collapse: collapse; }
        .lh-table td { vertical-align: middle; }
        .lh-logo { width: 24%; }
        .lh-logo img { max-width: 100%; height: auto; }
        .lh-title { text-align: right; }
        .lh-title h2 { margin: 0 0 4px; font-size: 18px; }
        .lh-address { display: block; width: 100%; height: auto; margin-top: 8px; }
        .page-letterhead { position: fixed; bottom: 0; left: 28px; right: 28px; text-align: center; }
        .company { font-size: 15px; font-weight: bold; }
        .muted { color: #63768a; font-size: 10px; }
        .meta-table, .items-table { width: 100%; border-collapse: collapse; margin-top: 12px; }
        .meta-table td { padding: 4px 6px; vertical-align: top; }
        .items-table th { background: #172d43; color: #ffffff; text-align: left; padding: 7px 8px; font-size: 10px; }
        .items-table td { border-bottom: 1px solid #d7e0ea; padding: 7px 8px; }
        .right { text-align: right; }
        .totals { margin-top: 14px; width: 45%; margin-left: auto; border-collapse: collapse; }
        .totals td { padding: 4px 6px; }
        .totals .grand { font-weight: bold; font-size: 12px; border-top: 2px solid #172d43; }
        .badge { display: inline-block; padding: 4px 8px; border: 1px solid #172d43; font-weight: bold; font-size: 10px; margin-top: 10px; }
        .footer { margin-top: 28px; border-top: 1px solid #d7e0ea; padding-top: 8px; font-size: 9px; color: #63768a; }
    </style>
</head>
<body>
    @php
        $monthNames = [
            'Januari' => 'January',
            'Februari' => 'February',
            'Maret' => 'March',
            'April' => 'April',
            'Mei' => 'May',
            'Juni' => 'June',
            'Juli' => 'July',
            'Agustus' => 'August',
            'September' => 'September',
            'Oktober' => 'October',
            'November' => 'November',
            'Desember' => 'December',
        ];
    @endphp

    <div class="letterhead">
        <table class="lh-table">
            <tr>
                <td class="lh-logo">
                    @if(!empty($letterheadLogo))
                        <img src="{{ $letterheadLogo }}" alt="{{ $companyName }}">
                    @else
                        <div class="company">{{ $companyName }}</div>
                    @endif
                </td>
                <td class="lh-title">
                    <h2>INVOICE {{ $invoice->invoice_number }}</h2>
                    <div class="badge">STATUS: {{ strtoupper($invoice->status) }}</div>
                </td>
            </tr>
        </table>
    </div>

    <table class="meta-table">
        <tr>
            <td style="width: 55%;">
                <strong>Billed To:</strong><br>
                {{ $invoice->customer->company_name }}<br>
                Attn: {{ $invoice->customer->billing_name }}<br>
                {{ $invoice->customer->billing_email }}<br>
                @if($invoice->customer->tax_id_npwp)
                    NPWP: {{ $invoice->customer->tax_id_npwp }}<br>
                @endif
                @if($invoice->customer->address)
                    {{ $invoice->customer->address }}
                @endif
            </td>
            <td style="width: 45%;">
                <strong>Issue Date:</strong> {{ ($invoice->issued_at ?? $invoice->created_at)->format('d/m/Y') }}<br>
                <strong>Due Date:</strong> {{ $invoice->due_date->format('d/m/Y') }}<br>
                <strong>Currency:</strong> {{ $invoice->currency }}<br>
                @if($invoice->paid_at)
                    <strong>Payment Date:</strong> {{ $invoice->paid_at->format('d/m/Y H:i') }}
                @endif
            </td>
        </tr>
    </table>

    <table class="items-table">
        <thead>
            <tr>
                <th>Service Description</th>
                <th>Period</th>
                <th class="right">Qty</th>
                <th class="right">Unit Price</th>
                <th class="right">Subtotal</th>
            </tr>
        </thead>
        <tbody>
            @foreach($invoice->items as $item)
                <tr>
                    <td>{{ str_replace(array_keys($monthNames), array_values($monthNames), $item->description) }}</td>
                    <td>
                        @if($item->period_start && $item->period_end)
                            {{ $item->period_start->format('d/m/Y') }} - {{ $item->period_end->format('d/m/Y') }}
                        @else
                            -
                        @endif
                    </td>
                    <td class="right">{{ $item->quantity }}</td>
                    <td class="right">Rp {{ number_format($item->unit_price_idr, 0, ',', '.') }}</td>
                    <td class="right">Rp {{ number_format($item->line_total_idr, 0, ',', '.') }}</td>
                </tr>
            @endforeach
        </tbody>
    </table>

    <table class="totals">
        <tr>
            <td>Subtotal</td>
            <td class="right">Rp {{ number_format($invoice->subtotal_idr, 0, ',', '.') }}</td>
        </tr>
        @if(($invoice->discount_idr ?? 0) > 0)
        <tr>
            <td>Diskon</td>
            <td class="right">- Rp {{ number_format($invoice->discount_idr, 0, ',', '.') }}</td>
        </tr>
        @endif
        <tr>
            <td>VAT ({{ $invoice->tax_rate_percent }}%)</td>
            <td class="right">Rp {{ number_format($invoice->tax_idr, 0, ',', '.') }}</td>
        </tr>
        <tr class="grand">
            <td>Invoice Total</td>
            <td class="right">Rp {{ number_format($invoice->total_idr, 0, ',', '.') }}</td>
        </tr>
        <tr>
            <td>Paid</td>
            <td class="right">Rp {{ number_format($invoice->paid_idr, 0, ',', '.') }}</td>
        </tr>
        <tr>
            <td>Balance Due</td>
            <td class="right">Rp {{ number_format($invoice->outstandingIdr(), 0, ',', '.') }}</td>
        </tr>
    </table>

    <div style="margin-top: 18px;">
        <strong>Payment Instructions:</strong><br>
        <span class="muted">{{ $bankAccountInfo }}</span>
    </div>

    <div class="footer">
        This electronic document is issued by {{ $companyName }}. This invoice is not proof of payment unless the status is recorded as PAID.
    </div>

    @if(!empty($letterheadAddress))
        <div class="page-letterhead">
            <img class="lh-address" src="{{ $letterheadAddress }}" alt="{{ $companyName }}">
        </div>
    @endif
</body>
</html>
