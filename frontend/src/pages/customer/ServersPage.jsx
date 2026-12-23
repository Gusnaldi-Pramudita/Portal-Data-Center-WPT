import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { formatDate } from "../../api.js";
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  InlineNotice,
  Modal,
  OperationalStatusBadge,
  PageHeading,
  SearchBox,
  ServerGridSkeleton,
  StatCard,
  StatusBadge
} from "../../components/ui/index.jsx";
import { useAuth } from "../../auth.jsx";
import { useResource } from "../../hooks.js";
import { formatOperationalSummaryLine } from "../../utils/operationalStatus.js";

export default function ServersPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useResource("/api/customer/servers");
  const [filter, setFilter] = useState("Semua");
  const [query, setQuery] = useState("");
  const [detailServer, setDetailServer] = useState(null);

  const allServers = data || [];
  const activeCount = useMemo(() => allServers.filter((s) => s.status === "Aktif").length, [allServers]);
  const statuses = useMemo(
    () => ["Semua", ...Array.from(new Set(allServers.map((s) => s.status).filter(Boolean)))],
    [allServers]
  );

  const servers = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allServers.filter((server) => {
      if (filter !== "Semua" && server.status !== filter) return false;
      if (!term) return true;
      return `${server.hostname || ""} ${server.service || ""} ${server.location || ""} ${server.serial || ""}`
        .toLowerCase()
        .includes(term);
    });
  }, [allServers, filter, query]);

  return (
    <>
      <PageHeading
        eyebrow="CUSTOMER / INFRASTRUCTURE"
        title="Server & layanan saya"
        description="Inventaris server, colocation, dan layanan Data Center yang terhubung ke akun perusahaan Anda."
        action={
          user.permissions?.requestSmartHands ? (
            <Link className="button button-primary" to="/portal/tickets">
              <Icon name="ticket" size={15} />
              <span>Request Smart Hands</span>
            </Link>
          ) : null
        }
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label="Total perangkat" value={allServers.length} note="Terdaftar atas akun Anda" icon="server" tone="blue" />
          <StatCard label="Layanan aktif" value={activeCount} note="Status operasional aktif" icon="check" tone="green" />
        </div>
      )}

      <div style={{ marginBottom: "16px" }}>
        <InlineNotice>
          Status berasal dari pencatatan layanan WPT. Integrasi telemetry real-time dapat ditambahkan sesuai kesiapan infrastruktur.
        </InlineNotice>
      </div>

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>Perangkat terdaftar</h2>
            <p>
              Menampilkan {servers.length} dari {allServers.length} perangkat pada akun customer Anda.
            </p>
          </div>
          <div className="toolbar-controls">
            <div className="filter-buttons">
              {statuses.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={filter === value ? "filter-active" : ""}
                  onClick={() => setFilter(value)}
                >
                  {value}
                </button>
              ))}
            </div>
            <SearchBox value={query} onChange={setQuery} placeholder="Cari hostname, layanan, lokasi..." />
          </div>
        </div>

        {error ? (
          <ErrorState title="Gagal memuat daftar server" message={error} onRetry={reload} />
        ) : loading ? (
          <ServerGridSkeleton />
        ) : servers.length ? (
          <div className="server-grid" style={{ padding: "0 16px 16px" }}>
            {servers.map((server) => (
              <article className="server-detail-card" key={server.id}>
                <div className="server-detail-header">
                  <span className="server-icon">
                    <Icon name="server" size={18} />
                  </span>
                  <StatusBadge value={server.status} />
                </div>
                <h2>{server.hostname}</h2>
                <p>{server.service}</p>
                <dl>
                  <div>
                    <dt>Lokasi</dt>
                    <dd>{server.location}</dd>
                  </div>
                  <div>
                    <dt>Serial number</dt>
                    <dd>{server.serial || "—"}</dd>
                  </div>
                  <div>
                    <dt>Catatan aset</dt>
                    <dd>{server.assetId || "Catatan lama"}</dd>
                  </div>
                  <div>
                    <dt>Status telemetry</dt>
                    <dd>
                      <OperationalStatusBadge status={server.monitoringStatus || null} />
                      <small className="cell-sub">
                        {formatOperationalSummaryLine(server.monitoringStatus || null, server.monitoringUpdatedAt)}
                      </small>
                    </dd>
                  </div>
                </dl>
                <div className="button-row" style={{ marginTop: "12px", flexWrap: "wrap" }}>
                  <Button type="button" variant="secondary" onClick={() => setDetailServer(server)}>
                    Detail layanan
                  </Button>
                  {user.permissions?.requestSmartHands && (
                    <Link className="button button-primary" to="/portal/tickets">
                      Smart Hands
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState title="Belum ada perangkat yang sesuai dengan filter." icon="server" />
        )}
      </section>

      {detailServer && (
        <Modal title={`Detail Layanan — ${detailServer.hostname}`} onClose={() => setDetailServer(null)}>
          <div className="detail-stack">
            <div className="detail-header-row">
              <div>
                <strong>{detailServer.service}</strong>
                <div className="cell-sub">{detailServer.location}</div>
              </div>
              <StatusBadge value={detailServer.status} />
            </div>
            <dl className="detail-kv-grid">
              <div>
                <dt>Hostname</dt>
                <dd>{detailServer.hostname}</dd>
              </div>
              <div>
                <dt>Serial Number</dt>
                <dd>{detailServer.serial || "—"}</dd>
              </div>
              <div>
                <dt>ID Aset</dt>
                <dd>{detailServer.assetId || "Catatan lama"}</dd>
              </div>
              <div>
                <dt>Persetujuan</dt>
                <dd>{detailServer.approvalId || (detailServer.assetId ? "Dicatat oleh WPT" : "Catatan lama")}</dd>
              </div>
              {detailServer.requestedBy && (
                <div>
                  <dt>Diajukan Oleh</dt>
                  <dd>
                    {detailServer.requestedBy}
                    {detailServer.requestedAt ? ` · ${formatDate(detailServer.requestedAt, true)}` : ""}
                  </dd>
                </div>
              )}
              {detailServer.approvedAt && (
                <div>
                  <dt>Disetujui</dt>
                  <dd>
                    {formatDate(detailServer.approvedAt, true)} oleh {detailServer.approvedBy || "Admin WPT"}
                  </dd>
                </div>
              )}
            </dl>
            <div className="modal-actions">
              <Button type="button" variant="secondary" onClick={() => setDetailServer(null)}>
                Tutup
              </Button>
              {user.permissions?.requestSmartHands && (
                <Link className="button button-primary" to="/portal/tickets">
                  Ajukan Smart Hands
                </Link>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
