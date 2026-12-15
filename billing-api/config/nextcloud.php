<?php

return [
    'enabled' => filter_var(env('NEXTCLOUD_WEBDAV_ENABLED', false), FILTER_VALIDATE_BOOL),
    'base_url' => rtrim((string) env('NEXTCLOUD_WEBDAV_BASE_URL', ''), '/'),
    'username' => (string) env('NEXTCLOUD_WEBDAV_USER', ''),
    'password' => (string) env('NEXTCLOUD_WEBDAV_PASSWORD', ''),
    'base_path' => trim((string) env('NEXTCLOUD_WEBDAV_BASE_PATH', 'WPTech-Portal/Billing/Invoices'), '/'),
    'verify_tls' => true,
    'timeout_seconds' => (int) env('NEXTCLOUD_WEBDAV_TIMEOUT_SECONDS', 30),
];
