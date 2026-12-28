import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import wptLogo from "../../assets/wpt-logo.png";
import { formatIncidentStatus, formatOperationalStatus } from "../../utils/operationalStatus.js";

const iconPaths = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /></>,
  server: <><rect x="3" y="4" width="18" height="7" rx="2" /><rect x="3" y="13" width="18" height="7" rx="2" /><path d="M7 7.5h.01M7 16.5h.01M11 8h6m-6 9h6" /></>,
  rack: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 7h8M8 12h8M8 17h8" /></>,
  ticket: <><path d="M4 5h16v4a3 3 0 0 0 0 6v4H4v-4a3 3 0 0 0 0-6V5Z" /><path d="M13 8v2m0 4v2" /></>,
  invoice: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
  activity: <><path d="M3 12h4l3-8 4 16 3-8h4" /></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4m4-5 5 5 5-5m-5 5V3" /></>,
  logout: <><path d="M10 17l5-5-5-5m5 5H3" /><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7" /></>,
  approval: <><path d="m9 12 2 2 4-4" /><circle cx="12" cy="12" r="9" /></>,
  menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
  close: <><path d="m18 6-12 12M6 6l12 12" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.7-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.7 1l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 2Z" /></>,
  arrow: <><path d="M7 17 17 7M7 7h10v10" /></>,
  check: <><path d="M20 6 9 17l-5-5" /></>,
  chevronLeft: <><path d="m15 18-6-6 6-6" /></>,
  chevronRight: <><path d="m9 18 6-6-6-6" /></>,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 8v4m0 4h.01" /></>,
  home: <><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" /></>,
  checkCircle: <><circle cx="12" cy="12" r="9" /><path d="m9 12 2 2 4-4" /></>,
  alertTriangle: <><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" /><path d="M12 9v4m0 4h.01" /></>,
  alertOctagon: <><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" /><path d="M12 8v4m0 4h.01" /></>,
  xCircle: <><circle cx="12" cy="12" r="9" /><path d="m15 9-6 6m0-6 6 6" /></>,
  wrench: <><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z" /></>,
  helpCircle: <><circle cx="12" cy="12" r="9" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3m.08 4h.01" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  moon: <><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" /></>
};

export function Icon({ name, size = 18 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[name] || iconPaths.grid}</svg>;
}

export function LoadingScreen({ label = "Memeriksa sesi..." }) {
  return <div className="loading-screen" role="status" aria-live="polite">
    <div className="loading-screen-card">
      <img src={wptLogo} alt="WPT Tech" />
      <span className="loading-orbit" aria-hidden="true"><i /><i /><i /></span>
      <strong>{label}</strong>
      <span className="loading-progress" aria-hidden="true"><i /></span>
      <small>DATA CENTER PORTAL</small>
    </div>
  </div>;
}

export function Skeleton({ className = "" }) {
  return <span aria-hidden="true" className={`skeleton ${className}`} />;
}

export function DashboardSkeleton() {
  return <div className="dashboard-skeleton" aria-label="Memuat ringkasan operasional">
    <div className="skeleton-heading"><Skeleton className="skeleton-eyebrow" /><Skeleton className="skeleton-title" /><Skeleton className="skeleton-copy" /></div>
    <div className="stats-grid">{[1, 2, 3, 4].map((key) => <article className="stat-card skeleton-card" key={key}><Skeleton className="skeleton-icon" /><div className="skeleton-stat-copy"><Skeleton /><Skeleton /><Skeleton /></div></article>)}</div>
    <div className="dashboard-columns"><section className="panel skeleton-panel"><Skeleton className="skeleton-panel-title" />{[1, 2, 3, 4].map((key) => <Skeleton className="skeleton-row" key={key} />)}</section><section className="panel skeleton-panel"><Skeleton className="skeleton-panel-title" />{[1, 2, 3].map((key) => <Skeleton className="skeleton-row" key={key} />)}</section></div>
  </div>;
}

export function CardGridSkeleton({ count = 4 }) {
  return <div className="cabinet-grid" aria-label="Memuat data kabinet">{Array.from({ length: count }, (_, index) => <article className="cabinet-card skeleton-card" key={index}><div className="skeleton-card-header"><Skeleton className="skeleton-icon" /><Skeleton className="skeleton-pill" /></div><Skeleton className="skeleton-title" /><Skeleton className="skeleton-copy" /><Skeleton className="skeleton-meter" /><Skeleton className="skeleton-row" /><Skeleton className="skeleton-row" /></article>)}</div>;
}

export function ServerGridSkeleton({ count = 2 }) {
  return <div className="server-grid" aria-label="Memuat server">{Array.from({ length: count }, (_, index) => <article className="server-detail-card skeleton-card" key={index}><div className="skeleton-card-header"><Skeleton className="skeleton-icon" /><Skeleton className="skeleton-pill" /></div><Skeleton className="skeleton-title" /><Skeleton className="skeleton-copy" /><Skeleton className="skeleton-row" /><Skeleton className="skeleton-row" /><Skeleton className="skeleton-row" /></article>)}</div>;
}

export function TableSkeleton({ rows = 5, columns = 5 }) {
  return <div className="skeleton-table" aria-label="Memuat data">
    <div className="skeleton-table-row skeleton-table-head">{Array.from({ length: columns }, (_, index) => <Skeleton key={index} />)}</div>
    {Array.from({ length: rows }, (_, row) => <div className="skeleton-table-row" key={row}>{Array.from({ length: columns }, (_, column) => <Skeleton key={column} />)}</div>)}
  </div>;
}

export function SettingsSkeleton() {
  return <div className="settings-skeleton" aria-label="Memeriksa konfigurasi">
    <div className="settings-hero skeleton-card"><div className="settings-hero-copy"><Skeleton className="skeleton-eyebrow" /><Skeleton className="skeleton-title" /><Skeleton className="skeleton-copy" /></div><Skeleton className="skeleton-pill" /></div>
    <div className="settings-grid">{[1, 2].map((key) => <section className="panel skeleton-panel" key={key}><Skeleton className="skeleton-panel-title" />{[1, 2, 3, 4].map((row) => <Skeleton className="skeleton-row" key={row} />)}</section>)}</div>
  </div>;
}

export function Button({ children, variant = "primary", icon, className = "", ...props }) {
  return <button className={`button button-${variant} ${className}`} {...props}>{icon && <Icon name={icon} size={16} />}{children}</button>;
}

export function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

export function StatCard({ label, value, note, icon, tone = "blue" }) {
  return <article className="stat-card"><span className={`stat-icon tone-${tone}`}><Icon name={icon} size={19} /></span><div className="stat-copy"><strong>{value}</strong><span>{label}</span><small>{note}</small></div></article>;
}

import { useT } from "../../i18n.jsx";

export function OperationalStatusBadge({ status }) {
  const { t } = useT();
  const formatted = formatOperationalStatus(status);
  const labels = {
    "Menunggu": t("status.pending"),
    "Dalam proses": t("status.inProgress"),
    "Selesai": t("status.completed")
  };
  const keyLabels = {
    healthy: t("status.normal"),
    warning: t("status.warning"),
    degraded: t("status.degraded"),
    critical: t("status.critical"),
    offline: t("status.offline"),
    maintenance: t("status.maintenance"),
    unknown: t("status.unknown")
  };
  const label = keyLabels[formatted.key] || labels[status] || formatted.label;
  return (
    <span
      className={`status-badge badge-${formatted.tone}`}
      role="status"
      aria-label={`${t("status.operational")}: ${label}`}
    >
      <Icon name={formatted.icon} size={13} />
      <span>{label}</span>
    </span>
  );
}

export function IncidentStatusBadge({ status }) {
  const { t } = useT();
  const formatted = formatIncidentStatus(status);
  const labels = {
    "Menunggu": t("status.pending"),
    "Dalam proses": t("status.inProgress"),
    "Selesai": t("status.completed")
  };
  const keyLabels = {
    open: t("status.open"),
    acknowledged: t("status.acknowledged"),
    in_progress: t("status.inProgress"),
    resolved: t("status.completed"),
    rejected: t("status.rejected"),
    unknown: t("status.unknown")
  };
  const label = keyLabels[formatted.key] || labels[status] || formatted.label;
  return (
    <span
      className={`status-badge badge-${formatted.tone}`}
      role="status"
      aria-label={`${t("status.incident")}: ${label}`}
    >
      <Icon name={formatted.icon} size={13} />
      <span>{label}</span>
    </span>
  );
}

export function StatusBadge({ value }) {
  const { t } = useT();
  const labels = {
    "Menunggu": t("status.pending"),
    "Disetujui": t("status.approved"),
    "Ditolak": t("status.rejected"),
    "Aktif": t("status.active"),
    "Tidak aktif": t("status.inactive"),
    "Tersimpan": t("status.stored"),
    "Dalam perpindahan": t("status.inTransit"),
    "Dikirim": t("status.shipped"),
    "Diterima": t("status.received"),
    "Selesai": t("status.completed"),
    "Berhasil": t("status.success"),
    "Gagal": t("status.failed"),
    "Diproses": t("status.processing"),
    "Draf": t("status.draft"),
    "Diterbitkan": t("status.issued"),
    "Terbit": t("status.issued"),
    "Lunas": t("status.paid"),
    "Jatuh Tempo": t("status.overdue"),
    "Jatuh tempo": t("status.overdue"),
    "Sebagian": t("status.partial"),
    "Dibatalkan": t("status.cancelled"),
    "Void": t("status.void"),
    "Terlambat": t("status.overdue"),
    "Dalam proses": t("status.inProgress")
  };
  const tone = ["Aktif", "Selesai", "Disetujui", "Lunas", "Terbit"].includes(value)
    ? "green"
    : ["Diterbitkan", "Dalam proses", "Diproses"].includes(value)
      ? "blue"
      : ["Ditolak", "Terlambat", "Jatuh Tempo"].includes(value)
        ? "red"
        : ["Draf", "Dibatalkan", "Void"].includes(value)
          ? "slate"
          : "amber";
  return <span className={`status-badge badge-${tone}`}><i />{labels[value] || value}</span>;
}

export function EmptyState({ title = "Belum ada data.", description = "", icon = "grid", action = null }) {
  return <div className="empty-state">
    <span className="empty-icon"><Icon name={icon} size={20} /></span>
    <div>
      <strong>{title}</strong>
      {description && <p className="empty-description">{description}</p>}
    </div>
    {action}
  </div>;
}

export function ErrorState({ title = "Gagal memuat data", message, onRetry = null }) {
  return <div className="notice notice-error error-state" role="alert">
    <Icon name="alert" size={18} />
    <div style={{ flex: 1 }}>
      <strong>{title}</strong>
      {message && <div>{message}</div>}
    </div>
    {onRetry && <Button type="button" variant="secondary" onClick={onRetry}>Coba lagi</Button>}
  </div>;
}

export function Breadcrumbs({ items = [] }) {
  return <nav className="breadcrumbs" aria-label="Breadcrumb">
    <ol>
      {items.map((item, index) => {
        const isLast = index === items.length - 1;
        return <li key={`${item.label}-${index}`}>
          {index > 0 && <span className="breadcrumb-divider" aria-hidden="true">/</span>}
          {isLast ? <strong aria-current="page">{item.label}</strong> : <span className="breadcrumb-muted">{item.label}</span>}
        </li>;
      })}
    </ol>
  </nav>;
}

export function ConfirmDialog({ title, message, confirmLabel = "Lanjutkan", cancelLabel = "Batal", onConfirm, onClose, busy = false }) {
  return <Modal title={title} onClose={onClose}>
    <div className="modal-form">
      <p style={{ margin: 0, color: "var(--color-text)", lineHeight: 1.5 }}>{message}</p>
      <div className="modal-actions">
        <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>{cancelLabel}</Button>
        <Button type="button" onClick={onConfirm} disabled={busy}>{busy ? "Memproses..." : confirmLabel}</Button>
      </div>
    </div>
  </Modal>;
}

export function DataTable({ columns, rows, empty = "Belum ada data." }) {
  if (!rows.length) return <EmptyState title={empty} />;
  return <div className="table-scroll"><table><thead><tr>{columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row.id}>{columns.map((column) => <td key={column.key}>{column.render ? column.render(row) : row[column.key]}</td>)}</tr>)}</tbody></table></div>;
}

export function SearchBox({ value, onChange, placeholder = "Cari..." }) {
  return <label className="search-box"><Icon name="search" size={16} /><input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} /></label>;
}

export function Modal({ title, onClose, children }) {
  const closeButtonRef = useRef(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();
    function closeOnEscape(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [onClose]);

  return createPortal(
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <header><div><span className="eyebrow">WPT DATA CENTER</span><h2 id="modal-title">{title}</h2></div><button ref={closeButtonRef} className="icon-button" onClick={onClose} aria-label="Tutup"><Icon name="close" /></button></header>
        {children}
      </section>
    </div>,
    document.body
  );
}

export function FormModal({ title, fields, submitLabel = "Simpan", onClose, onSubmit }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      await onSubmit(values);
      onClose();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return <Modal title={title} onClose={onClose}><form className="modal-form" onSubmit={submit}>{fields.map((field) => <label key={field.name}>{field.label}{field.type === "select" ? <select name={field.name} defaultValue={field.value} required={field.required !== false}>{field.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select> : field.type === "textarea" ? <textarea name={field.name} placeholder={field.placeholder} rows={3} required={field.required !== false} /> : <input name={field.name} type={field.type || "text"} placeholder={field.placeholder} min={field.min} max={field.max} minLength={field.minLength} step={field.step} defaultValue={field.value} required={field.required !== false} />}</label>)}{error && <div className="form-error" role="alert">{error}</div>}<div className="modal-actions"><Button type="button" variant="secondary" onClick={onClose}>Batal</Button><Button type="submit" disabled={busy}>{busy ? "Menyimpan..." : submitLabel}</Button></div></form></Modal>;
}

export function InlineNotice({ children, tone = "info" }) {
  return <div className={`notice notice-${tone}`}>{children}</div>;
}

export function useToast() {
  const [message, setMessage] = useState("");
  function show(nextMessage) {
    setMessage(nextMessage);
    window.setTimeout(() => setMessage(""), 4500);
  }
  return { message, show, Toast: () => message ? <div className="toast" role="status">{message}</div> : null };
}
