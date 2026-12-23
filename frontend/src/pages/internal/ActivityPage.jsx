import { useMemo, useState } from "react";
import {
  EmptyState,
  ErrorState,
  InlineNotice,
  PageHeading,
  SearchBox,
  StatusBadge,
  TableSkeleton
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { formatWibTimestamp } from "../../utils/operationalStatus.js";

export default function ActivityPage() {
  const { data, loading, error, reload } = useResource("/api/internal/activity");
  const [query, setQuery] = useState("");

  const allEvents = data || [];
  const filteredEvents = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return allEvents;
    return allEvents.filter((event) =>
      `${event.action || ""} ${event.detail || ""} ${event.actor || ""}`.toLowerCase().includes(term)
    );
  }, [allEvents, query]);

  return (
    <>
      <PageHeading
        eyebrow="INTERNAL / AUDIT"
        title="Log aktivitas operasional"
        description="Jejak perubahan operasional portal untuk audit internal dan keamanan."
      />
      <div style={{ marginBottom: "16px" }}>
        <InlineNotice>
          Audit trail aktif — setiap aktivitas portal tercatat dengan identitas pengguna dan waktu WIB.
        </InlineNotice>
      </div>
      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>Aktivitas terbaru</h2>
            <p>
              Menampilkan {filteredEvents.length} dari {allEvents.length} catatan tersimpan.
            </p>
          </div>
          <SearchBox value={query} onChange={setQuery} placeholder="Cari aksi, detail, atau aktor..." />
        </div>
        {error ? (
          <ErrorState title="Gagal memuat log aktivitas" message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={5} columns={4} />
        ) : filteredEvents.length ? (
          <div className="audit-list">
            {filteredEvents.map((event) => (
              <article className="audit-row" key={event.id}>
                <span className="audit-marker" />
                <div>
                  <strong>{event.action}</strong>
                  <small>{event.detail}</small>
                </div>
                <span>{event.actor}</span>
                <time>{formatWibTimestamp(event.createdAt)}</time>
                <StatusBadge value="Tercatat" />
              </article>
            ))}
          </div>
        ) : (
          <EmptyState title="Belum ada catatan aktivitas yang sesuai filter." icon="activity" />
        )}
      </section>
    </>
  );
}
