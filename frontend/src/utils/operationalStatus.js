export const OPERATIONAL_STATUS_MAP = {
  healthy: {
    key: "healthy",
    label: "Normal",
    tone: "green",
    icon: "checkCircle"
  },
  warning: {
    key: "warning",
    label: "Peringatan",
    tone: "amber",
    icon: "alertTriangle"
  },
  degraded: {
    key: "degraded",
    label: "Performa Menurun",
    tone: "amber",
    icon: "activity"
  },
  critical: {
    key: "critical",
    label: "Kritis",
    tone: "red",
    icon: "alertOctagon"
  },
  offline: {
    key: "offline",
    label: "Tidak Terhubung",
    tone: "red",
    icon: "xCircle"
  },
  maintenance: {
    key: "maintenance",
    label: "Pemeliharaan",
    tone: "blue",
    icon: "wrench"
  },
  unknown: {
    key: "unknown",
    label: "Tidak Diketahui",
    tone: "slate",
    icon: "helpCircle"
  }
};

const OPERATIONAL_SYNONYMS = {
  healthy: "healthy",
  normal: "healthy",
  online: "healthy",
  up: "healthy",
  ok: "healthy",
  warning: "warning",
  warn: "warning",
  peringatan: "warning",
  degraded: "degraded",
  "performa menurun": "degraded",
  critical: "critical",
  kritis: "critical",
  disaster: "critical",
  high: "critical",
  offline: "offline",
  down: "offline",
  unreachable: "offline",
  "tidak terhubung": "offline",
  maintenance: "maintenance",
  pemeliharaan: "maintenance",
  unknown: "unknown",
  "tidak diketahui": "unknown"
};

/**
 * Formats an infrastructure monitoring status strictly.
 * Business/workflow states (active, inactive, pending, disabled) are intentionally
 * NOT inferred as infrastructure health and map to `unknown`.
 */
export function formatOperationalStatus(rawStatus) {
  if (typeof rawStatus !== "string") {
    return OPERATIONAL_STATUS_MAP.unknown;
  }
  const normalized = rawStatus.trim().toLowerCase();
  if (!normalized) {
    return OPERATIONAL_STATUS_MAP.unknown;
  }
  const mappedKey = OPERATIONAL_SYNONYMS[normalized];
  if (!mappedKey) {
    return OPERATIONAL_STATUS_MAP.unknown;
  }
  return OPERATIONAL_STATUS_MAP[mappedKey];
}

const INCIDENT_STATUS_MAP = {
  open: { key: "open", label: "Terbuka", tone: "amber" },
  menunggu: { key: "open", label: "Menunggu", tone: "amber" },
  terbuka: { key: "open", label: "Terbuka", tone: "amber" },
  acknowledged: { key: "acknowledged", label: "Diakui", tone: "blue" },
  diakui: { key: "acknowledged", label: "Diakui", tone: "blue" },
  in_progress: { key: "in_progress", label: "Dalam Penanganan", tone: "blue" },
  "dalam proses": { key: "in_progress", label: "Dalam proses", tone: "blue" },
  "dalam penanganan": { key: "in_progress", label: "Dalam Penanganan", tone: "blue" },
  resolved: { key: "resolved", label: "Selesai", tone: "green" },
  selesai: { key: "resolved", label: "Selesai", tone: "green" },
  disetujui: { key: "approved", label: "Disetujui", tone: "green" },
  ditolak: { key: "rejected", label: "Ditolak", tone: "red" }
};

/**
 * Formats incident/ticket workflow lifecycle separately from infrastructure health.
 */
export function formatIncidentStatus(rawStatus) {
  if (typeof rawStatus !== "string" || !rawStatus.trim()) {
    return { key: "unknown", label: "Tidak Diketahui", tone: "slate" };
  }
  const normalized = rawStatus.trim().toLowerCase();
  return INCIDENT_STATUS_MAP[normalized] || { key: normalized, label: rawStatus.trim(), tone: "amber" };
}

/**
 * Formats a UTC/ISO timestamp in Asia/Jakarta (WIB) using Indonesian locale.
 */
export function formatWibTimestamp(value) {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date);

  return `${formatted} WIB`;
}

export function formatOperationalSummaryLine(rawStatus, updatedAt) {
  const status = formatOperationalStatus(rawStatus);
  const ts = formatWibTimestamp(updatedAt);
  if (ts === "—") {
    return status.key === "unknown"
      ? `${status.label} · Data monitoring belum tersedia`
      : `${status.label} · Waktu pembaruan tidak tersedia`;
  }
  return `${status.label} · Terakhir diperbarui: ${ts}`;
}

/**
 * Aggregates resource health counts without deduplication errors or counting Unknown as Normal.
 */
export function aggregateOperationalHealth(items = []) {
  const counts = {
    total: 0,
    healthy: 0,
    warning: 0,
    degraded: 0,
    critical: 0,
    offline: 0,
    maintenance: 0,
    unknown: 0
  };
  if (!Array.isArray(items)) return counts;
  const seen = new Set();

  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const id = item.id ?? item.hostname ?? item.name;
    if (id !== undefined && id !== null) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    const status = formatOperationalStatus(item.monitoringStatus ?? item.healthStatus ?? item.operationalStatus);
    counts.total += 1;
    counts[status.key] += 1;
  }

  return counts;
}
