export async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    credentials: "same-origin",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    },
    body: options.body && typeof options.body !== "string"
      ? JSON.stringify(options.body)
      : options.body
  });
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
  return new Intl.DateTimeFormat("id-ID", withTime
    ? { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }
    : { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value));
}

export function formatMoney(value) {
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
}
