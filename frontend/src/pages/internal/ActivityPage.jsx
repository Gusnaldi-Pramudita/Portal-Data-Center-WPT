import { formatDate } from "../../api.js";
import { PageHeading, StatusBadge, TableSkeleton } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function ActivityPage() {
  const { data, loading, error } = useResource("/api/internal/activity");
  return <>
    <PageHeading eyebrow="INTERNAL / AUDIT" title="Log aktivitas" description="Jejak perubahan operasional portal untuk audit internal." />
    <div className="notice notice-info"><span className="audit-live-dot" /><span><strong>Audit trail aktif</strong><small>Aktivitas portal tercatat dengan pengguna dan waktu.</small></span></div>
    <section className="panel"><div className="table-toolbar"><div><h2>Aktivitas terbaru</h2><p>{data?.length || 0} catatan tersimpan.</p></div></div>{error ? <div className="notice notice-error">{error}</div> : loading ? <TableSkeleton rows={5} columns={4} /> : <div className="audit-list">{data.map((event) => <article className="audit-row" key={event.id}><span className="audit-marker" /><div><strong>{event.action}</strong><small>{event.detail}</small></div><span>{event.actor}</span><time>{formatDate(event.createdAt, true)}</time><StatusBadge value="Tercatat" /></article>)}</div>}</section>
  </>;
}
