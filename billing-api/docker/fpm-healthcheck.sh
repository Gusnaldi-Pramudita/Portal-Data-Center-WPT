#!/bin/sh
set -eu

output="$(SCRIPT_NAME=/up SCRIPT_FILENAME=/var/www/html/public/index.php REQUEST_METHOD=GET cgi-fcgi -bind -connect 127.0.0.1:9000 2>/dev/null)" || exit 1

printf '%s' "$output" | awk '
  BEGIN { bad = 0; has_ct = 0 }
  /^Status: [45][0-9][0-9]/ { bad = 1 }
  /^Content-Type:/ { has_ct = 1 }
  END { exit (bad == 1 || has_ct == 0) }
'
