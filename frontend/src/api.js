let csrfToken = "";

export function clearCsrfToken() {
  csrfToken = "";
}

async function ensureCsrfToken() {
  if (csrfToken) return csrfToken;
  const response = await fetch("/api/auth/csrf", {
    credentials: "same-origin",
    headers: { Accept: "application/json" }
  });
  if (!response.ok) throw new Error("Token keamanan tidak dapat disiapkan.");
  const result = await response.json();
  csrfToken = result?.csrfToken || "";
  if (!csrfToken) throw new Error("Token keamanan tidak tersedia.");
  return csrfToken;
}

export async function api(url, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const mutating = ["POST", "PUT", "PATCH", "DELETE"].includes(method);
  const csrfHeader = mutating ? { "X-CSRF-Token": await ensureCsrfToken() } : {};
  const response = await fetch(url, {
    ...options,
    credentials: "same-origin",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...csrfHeader,
      ...(options.headers || {})
    },
    body: options.body && typeof options.body !== "string"
      ? JSON.stringify(options.body)
      : options.body
  });
  if (response.ok && (url === "/api/auth/login" || url === "/api/auth/logout" || url === "/api/auth/register")) {
    clearCsrfToken();
    if (url !== "/api/auth/logout") await ensureCsrfToken();
  }
  const contentType = response.headers.get("content-type") || "";
  const result = contentType.includes("application/json") ? await response.json() : null;
  if (!response.ok) {
    const error = new Error(result?.error || "Permintaan tidak berhasil.");
    error.status = response.status;
    throw error;
  }
  return result;
}

export function formatDate(value, withTime = false) {
  if (!value) return "—";
  const locale = document.documentElement.lang === "en" ? "en-GB" : "id-ID";
  return new Intl.DateTimeFormat(locale, withTime
    ? { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }
    : { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}

export function formatMoney(value) {
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
}
