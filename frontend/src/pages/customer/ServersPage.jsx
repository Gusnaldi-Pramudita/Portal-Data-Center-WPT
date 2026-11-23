import { useState } from "react";
import { formatDate } from "../../api.js";
import { Button, PageHeading, ServerGridSkeleton, StatusBadge } from "../../components/ui/index.jsx";
import { useAuth } from "../../auth.jsx";
import { useResource } from "../../hooks.js";

export default function ServersPage() {
  const { user } = useAuth();
  const { data, loading, error } = useResource("/api/customer/servers");
  const [filter, setFilter] = useState("Semua");
  const servers = (data || []).filter((server) => filter === "Semua" || server.status === filter);
  return <>
    <PageHeading eyebrow="CUSTOMER / INFRASTRUCTURE" title="Server saya" description="Inventaris server dan posisi layanan colocation yang terhubung ke akun Anda." />
    <div className="notice notice-info"><span className="audit-live-dot" /><span><strong>Status operasional</strong><small>Status berasal dari pencatatan layanan WPT. Integrasi monitoring real-time dapat ditambahkan sesuai telemetry yang tersedia.</small></span></div>
    <section className="panel"><div className="table-toolbar"><div><h2>Perangkat terdaftar</h2><p>{data?.length || 0} perangkat pada akun customer Anda.</p></div><div className="filter-buttons">{["Semua", "Aktif"].map((value) => <button key={value} className={filter === value ? "filter-active" : ""} onClick={() => setFilter(value)}>{value}</button>)}</div></div>{error ? <div className="notice notice-error">{error}</div> : loading ? <ServerGridSkeleton /> : servers.length ? <div className="server-grid">{servers.map((server) => <article className="server-detail-card" key={server.id}><div className="server-detail-header"><span className="server-icon"><span className="server-glyph">▤</span></span><StatusBadge value={server.status} /></div><h2>{server.hostname}</h2><p>{server.service}</p><dl><div><dt>Lokasi</dt><dd>{server.location}</dd></div><div><dt>Serial number</dt><dd>{server.serial || "—"}</dd></div><div><dt>Catatan aset</dt><dd>{server.assetId || "Catatan lama"}<small className="cell-sub">{server.requestedBy ? `Diminta oleh ${server.requestedBy} · ${formatDate(server.requestedAt, true)}` : "Data sebelum audit terstruktur"}</small></dd></div><div><dt>Persetujuan</dt><dd>{server.approvalId || (server.assetId ? "Dicatat oleh WPT" : "Catatan lama")}{server.approvedAt && <small className="cell-sub">Disetujui {formatDate(server.approvedAt, true)} oleh {server.approvedBy || "Admin WPT"}</small>}</dd></div><div><dt>Status jaringan</dt><dd><span className="connection-status-inline"><i /> Terpantau</span></dd></div></dl>{user.permissions?.requestSmartHands && <Button variant="secondary" className="full-button" onClick={() => window.location.assign("/portal/tickets")}>Request Smart Hands</Button>}</article>)}</div> : <div className="empty-state">Belum ada perangkat terdaftar.</div>}</section>
  </>;
}
