<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="utf-8">
    <title>{{ $invoice->invoice_number }}</title>
    <style>
        body { font-family: DejaVu Sans, sans-serif; font-size: 11px; color: #172d43; margin: 28px; }
        .header { border-bottom: 2px solid #172d43; padding-bottom: 12px; margin-bottom: 18px; }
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
    <div class="header">
        <div class="company">{{ $companyName }}</div>
        <div class="muted">{{ $companyAddress }}</div>
        <h2 style="margin: 10px 0 2px;">INVOICE {{ $invoice->invoice_number }}</h2>
        <div class="badge">STATUS: {{ strtoupper($invoice->status) }}</div>
    </div>

    <table class="meta-table">
        <tr>
            <td style="width: 55%;">
                <strong>Ditagihkan Kepada:</strong><br>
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
                <strong>Tanggal Terbit:</strong> {{ ($invoice->issued_at ?? $invoice->created_at)->format('d/m/Y') }}<br>
                <strong>Jatuh Tempo:</strong> {{ $invoice->due_date->format('d/m/Y') }}<br>
                <strong>Mata Uang:</strong> {{ $invoice->currency }}<br>
                @if($invoice->paid_at)
                    <strong>Tanggal Lunas:</strong> {{ $invoice->paid_at->format('d/m/Y H:i') }}
                @endif
            </td>
        </tr>
    </table>

    <table class="items-table">
        <thead>
            <tr>
                <th>Deskripsi Layanan</th>
                <th>Periode</th>
                <th class="right">Qty</th>
                <th class="right">Harga Satuan</th>
                <th class="right">Subtotal</th>
            </tr>
        </thead>
        <tbody>
            @foreach($invoice->items as $item)
                <tr>
                    <td>{{ $item->description }}</td>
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
            <td>PPN ({{ $invoice->tax_rate_percent }}%)</td>
            <td class="right">Rp {{ number_format($invoice->tax_idr, 0, ',', '.') }}</td>
        </tr>
        <tr class="grand">
            <td>Total Tagihan</td>
            <td class="right">Rp {{ number_format($invoice->total_idr, 0, ',', '.') }}</td>
        </tr>
        <tr>
            <td>Sudah Dibayar</td>
            <td class="right">Rp {{ number_format($invoice->paid_idr, 0, ',', '.') }}</td>
        </tr>
        <tr>
            <td>Sisa Tagihan</td>
            <td class="right">Rp {{ number_format($invoice->outstandingIdr(), 0, ',', '.') }}</td>
        </tr>
    </table>

    <div style="margin-top: 18px;">
        <strong>Instruksi Pembayaran:</strong><br>
        <span class="muted">{{ $bankAccountInfo }}</span>
    </div>

    <div class="footer">
        Dokumen elektronik resmi diterbitkan oleh {{ $companyName }}. Invoice ini bukan bukti pembayaran kecuali status tercatat PAID.
    </div>
</body>
</html>
