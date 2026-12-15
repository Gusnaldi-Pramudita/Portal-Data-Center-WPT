Yth. {{ $invoice->customer->billing_name }} ({{ $invoice->customer->company_name }}),

Terlampir dokumen resmi untuk {{ $invoice->invoice_number }}.

Rincian singkat:
- Nomor Invoice: {{ $invoice->invoice_number }}
- Total Tagihan: Rp {{ number_format($invoice->total_idr, 0, ',', '.') }}
- Sudah Dibayar: Rp {{ number_format($invoice->paid_idr, 0, ',', '.') }}
- Jatuh Tempo: {{ $invoice->due_date->format('d/m/Y') }}
- Status: {{ strtoupper($invoice->status) }}

Terima kasih telah menggunakan layanan Data Center PT Widjaja Piranti Teknologi.
