<?php

return [
    'company_name' => env('BILLING_COMPANY_NAME', 'PT Widjaja Piranti Teknologi'),
    'company_address' => env('BILLING_COMPANY_ADDRESS', 'Jakarta, Indonesia'),
    'bank_account_info' => env('BILLING_BANK_ACCOUNT_INFO', 'BCA · Official account according to the WPT service contract'),
    'currency' => env('BILLING_CURRENCY', 'IDR'),
    'invoice_prefix' => env('BILLING_INVOICE_PREFIX', 'INV'),
    'tax_rate_percent' => (int) env('BILLING_TAX_RATE_PERCENT', 11),
    'default_due_days' => (int) env('BILLING_DEFAULT_DUE_DAYS', 14),
    'pdf_disk' => env('BILLING_PDF_DISK', 'billing_pdfs'),
    'legacy_portal_json_path' => env('BILLING_LEGACY_PORTAL_JSON', base_path('../data/portal.json')),
    'internal_shared_secret' => env('BILLING_INTERNAL_SHARED_SECRET', ''),
];
