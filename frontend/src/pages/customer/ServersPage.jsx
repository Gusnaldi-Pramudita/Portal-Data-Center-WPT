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
import { useT } from "../../i18n.jsx";
import { formatOperationalSummaryLine } from "../../utils/operationalStatus.js";

export default function ServersPage() {
  const { t, language } = useT();
  const { user } = useAuth();
  const { data, loading, error, reload } = useResource("/api/customer/servers");
  const [filter, setFilter] = useState("Semua");
  const [query, setQuery] = useState("");
  const [detailServer, setDetailServer] = useState(null);

  const allServers = data || [];
  const statusLabels = {
    Aktif: t("cs.statusAktif"),
    Maintenance: t("cs.statusMaintenance"),
    Down: t("cs.statusDown"),
    Planned: t("cs.statusPlanned"),
    Offline: t("cs.statusOffline")
  };
  const statusLabel = (value) => statusLabels[value] || value;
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
        eyebrow={t("cs.pageEyebrow")}
        title={t("cs.pageTitle")}
        description={t("cs.pageDescription")}
        action={
          user.permissions?.requestSmartHands ? (
            <Link className="button button-primary" to="/portal/tickets">
              <Icon name="ticket" size={15} />
              <span>{t("cs.requestSmartHands")}</span>
            </Link>
          ) : null
        }
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label={t("cs.statDevices")} value={allServers.length} note={t("cs.statDevicesNote")} icon="server" tone="blue" />
          <StatCard label={t("cs.statActive")} value={activeCount} note={t("cs.statActiveNote")} icon="check" tone="green" />
        </div>
      )}

      <div style={{ marginBottom: "16px" }}>
        <InlineNotice>{t("cs.notice")}</InlineNotice>
      </div>

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>{t("cs.listTitle")}</h2>
            <p>
              {t("cs.listSummary", { filtered: servers.length, total: allServers.length })}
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
                  {value === "Semua" ? t("cs.filterAll") : statusLabel(value)}
                </button>
              ))}
            </div>
            <SearchBox value={query} onChange={setQuery} placeholder={t("cs.searchPlaceholder")} />
          </div>
        </div>

        {error ? (
          <ErrorState title={t("cs.loadError")} message={error} onRetry={reload} />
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
                    <dt>{t("cs.location")}</dt>
                    <dd>{server.location}</dd>
                  </div>
                  <div>
                    <dt>{t("cs.serial")}</dt>
                    <dd>{server.serial || "—"}</dd>
                  </div>
                  <div>
                    <dt>{t("cs.assetNote")}</dt>
                    <dd>{server.assetId || t("cs.legacyNote")}</dd>
                  </div>
                  <div>
                    <dt>{t("cs.telemetry")}</dt>
                    <dd>
                      <OperationalStatusBadge status={server.monitoringStatus || null} />
                      <small className="cell-sub">
                        {formatOperationalSummaryLine(server.monitoringStatus || null, server.monitoringUpdatedAt, language)}
                      </small>
                    </dd>
                  </div>
                </dl>
                <div className="button-row" style={{ marginTop: "12px", flexWrap: "wrap" }}>
                  <Button type="button" variant="secondary" onClick={() => setDetailServer(server)}>
                    {t("cs.detailService")}
                  </Button>
                  {user.permissions?.requestSmartHands && (
                    <Link className="button button-primary" to="/portal/tickets">
                      {t("cs.smartHands")}
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState title={t("cs.empty")} icon="server" />
        )}
      </section>

      {detailServer && (
        <Modal title={t("cs.modalTitle", { hostname: detailServer.hostname })} onClose={() => setDetailServer(null)}>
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
                <dt>{t("cs.hostname")}</dt>
                <dd>{detailServer.hostname}</dd>
              </div>
              <div>
                <dt>{t("cs.serial")}</dt>
                <dd>{detailServer.serial || "—"}</dd>
              </div>
              <div>
                <dt>{t("cs.assetId")}</dt>
                <dd>{detailServer.assetId || t("cs.legacyNote")}</dd>
              </div>
              <div>
                <dt>{t("cs.approval")}</dt>
                <dd>
                  {detailServer.approvalId ||
                    (detailServer.assetId ? t("cs.wptRecorded") : t("cs.legacyNote"))}
                </dd>
              </div>
              {detailServer.requestedBy && (
                <div>
                  <dt>{t("cs.requestedBy")}</dt>
                  <dd>
                    {detailServer.requestedBy}
                    {detailServer.requestedAt ? ` · ${formatDate(detailServer.requestedAt, true)}` : ""}
                  </dd>
                </div>
              )}
              {detailServer.approvedAt && (
                <div>
                  <dt>{t("cs.approved")}</dt>
                  <dd>
                    {formatDate(detailServer.approvedAt, true)} {t("cs.approvedBy", {
                      name: detailServer.approvedBy || "WPT Admin"
                    })}
                  </dd>
                </div>
              )}
            </dl>
            <div className="modal-actions">
              <Button type="button" variant="secondary" onClick={() => setDetailServer(null)}>
                {t("cs.close")}
              </Button>
              {user.permissions?.requestSmartHands && (
                <Link className="button button-primary" to="/portal/tickets">
                  {t("cs.requestSmartHands")}
                </Link>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
