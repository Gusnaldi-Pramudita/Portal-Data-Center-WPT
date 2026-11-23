import { Link } from "react-router-dom";
import { api, formatDate } from "../../api.js";
import { DashboardSkeleton, PageHeading, StatCard, StatusBadge, TableSkeleton } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function DashboardPage() {
  const { data, loading, error } = useResource("/api/internal/dashboard");
  if (loading) return <DashboardSkeleton />;
  if (error) return <div className="notice notice-error">{error}</div>;

  return <>
    <PageHeading eyebrow="OVERVIEW / INTERNAL" title="Ringkasan operasional" description="Pantau aset, layanan, kapasitas, dan persetujuan Data Center." />
    <div className="stats-grid">
      <StatCard label="Perangkat tersimpan" value={data.stats.inventory} note="Tercatat di Data Center" icon="server" />
      <StatCard label="Rak kabinet" value={data.stats.cabinets} note="Kabinet terdaftar" icon="rack" tone="slate" />
      <StatCard label="Tiket aktif" value={data.stats.activeTickets} note="Menunggu tindak lanjut" icon="ticket" tone="amber" />
      <StatCard label="Pemakaian kapasitas" value={`${data.stats.rackUsage}%`} note="Akumulasi unit kabinet" icon="activity" tone="green" />
    </div>
    <div className="dashboard-columns">
      <section className="panel"><div className="panel-heading"><div><span className="panel-kicker">ASET & LOGISTIK</span><h2>Pergerakan terbaru</h2></div><Link className="text-link" to="/admin/inventory">Buka inventaris →</Link></div>{data.recentItems.length ? <div className="table-scroll"><table><thead><tr><th>PERANGKAT</th><th>ARAH</th><th>LOKASI</th><th>STATUS</th></tr></thead><tbody>{data.recentItems.map((item) => <tr key={item.id}><td><strong>{item.name}</strong><small className="cell-sub">{item.serial}</small></td><td>{item.direction}</td><td>{item.location}</td><td><StatusBadge value={item.status} /></td></tr>)}</tbody></table></div> : <div className="empty-state">Belum ada aktivitas inventaris.</div>}</section>
      <section className="panel"><div className="panel-heading"><div><span className="panel-kicker">SMART HANDS</span><h2>Tiket terbaru</h2></div><Link className="text-link" to="/admin/tickets">Semua tiket →</Link></div><div className="stack-list">{data.recentTickets.map((ticket) => <div className="list-row" key={ticket.id}><span className="list-indicator" /><div className="list-row-copy"><strong>{ticket.title}</strong><small>{ticket.id} · {ticket.client}</small></div><StatusBadge value={ticket.status} /></div>)}</div></section>
      <section className="panel"><div className="panel-heading"><div><span className="panel-kicker">AUDIT & KEAMANAN</span><h2>Aktivitas terbaru</h2></div><Link className="text-link" to="/admin/activity">Log aktivitas →</Link></div><div className="stack-list">{data.activity.slice(0, 5).map((activity) => <div className="activity-row" key={activity.id}><span className="activity-marker" /><div><strong>{activity.action}</strong><small>{activity.detail}</small></div><time>{formatDate(activity.createdAt, true)}</time></div>)}</div></section>
      <section className="panel"><div className="panel-heading"><div><span className="panel-kicker">KEBUTUHAN REVIEW</span><h2>Approval menunggu</h2></div><Link className="text-link" to="/admin/approvals">Tinjau →</Link></div><ApprovalPreview /></section>
    </div>
  </>;
}

function ApprovalPreview() {
  const { data, loading, error } = useResource("/api/internal/approvals");
  if (loading) return <div className="loading-inline"><TableSkeleton rows={2} columns={2} /></div>;
  if (error) return <div className="empty-state">{error}</div>;
  const pending = data.filter((approval) => approval.status === "Menunggu").slice(0, 4);
  return pending.length ? <div className="stack-list">{pending.map((approval) => <div className="list-row" key={approval.id}><span className="list-indicator indicator-amber" /><div className="list-row-copy"><strong>{approval.title}</strong><small>{approval.requester} · {approval.type}</small></div><span className="status-badge badge-amber"><i />Menunggu</span></div>)}</div> : <div className="empty-state">Tidak ada approval yang menunggu.</div>;
}
