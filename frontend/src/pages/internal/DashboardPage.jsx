import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, formatDate, formatMoney } from "../../api.js";
import {
  DashboardSkeleton,
  EmptyState,
  ErrorState,
  Icon,
  InlineNotice,
  PageHeading,
  StatCard,
  StatusBadge,
  TableSkeleton
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { useT } from "../../i18n.jsx";
import { BILLING_ENABLED } from "../../config.js";

function useOptionalResource(path, enabled = true) {
  const [state, setState] = useState({ data: null, loading: true, error: "" });

  useEffect(() => {
    if (!enabled) {
      setState({ data: null, loading: false, error: "" });
      return undefined;
    }
    let active = true;
    api(path)
      .then((result) => {
        if (active) setState({ data: result, loading: false, error: "" });
      })
      .catch((err) => {
        if (active) setState({ data: null, loading: false, error: err.message || "Tidak tersedia" });
      });
    return () => {
      active = false;
    };
  }, [path, enabled]);

  return state;
}

export default function DashboardPage() {
  const { data, loading, error, reload } = useResource("/api/internal/dashboard");
  const approvals = useOptionalResource("/api/internal/approvals");
  const cabinets = useOptionalResource("/api/internal/cabinets");
  const arrivals = useOptionalResource("/api/internal/arrivals");
  const legacyInvoices = useOptionalResource("/api/internal/invoices", BILLING_ENABLED);
  const billingStatus = useOptionalResource("/api/internal/billing/status", BILLING_ENABLED);
  const billingSummary = useOptionalResource("/api/internal/billing/summary", BILLING_ENABLED && Boolean(billingStatus.data?.configured));
  const { t, language } = useT();

  const directionLabel = (value) => {
    if (value === "Masuk") return t("dashboard.directionIn");
    if (value === "Keluar") return t("dashboard.directionOut");
    return value;
  };

  const translateActivity = (activity) => {
    if (language !== "en") return activity;
    const actions = { "Pengguna masuk": "User sign-in" };
    const details = { "Sesi portal dimulai": "Portal session started" };
    return {
      ...activity,
      action: actions[activity.action] || activity.action,
      detail: details[activity.detail] || activity.detail
    };
  };

  if (loading) return <DashboardSkeleton />;
  if (error) {
    return (
      <ErrorState
        title="Gagal memuat ringkasan operasional"
        message={error}
        onRetry={reload}
      />
    );
  }

  const pendingApprovals = Array.isArray(approvals.data)
    ? approvals.data.filter((item) => item.status === "Menunggu")
    : [];
  const pendingArrivals = Array.isArray(arrivals.data)
    ? arrivals.data.filter((item) => item.status === "Menunggu")
    : [];
  const cabinetList = Array.isArray(cabinets.data) ? cabinets.data : [];
  const legacyList = Array.isArray(legacyInvoices.data) ? legacyInvoices.data : [];
  const legacyUnpaid = legacyList.filter((inv) => inv.status !== "Lunas");
  const legacyUnpaidTotal = legacyUnpaid.reduce((sum, inv) => sum + Number(inv.amount || 0), 0);
  const billingData = billingSummary.data?.data || null;

  return (
    <>
      <PageHeading
        eyebrow={t("dashboard.pageEyebrow")}
        title={t("dashboard.pageTitle")}
        description={t("dashboard.pageDescription")}
        action={
          <div className="dashboard-quick-actions">
            <Link className="button button-secondary" to="/admin/inventory">
              <Icon name="server" size={15} />
              <span>{t("dashboard.quickInventory")}</span>
            </Link>
            <Link className="button button-secondary" to="/admin/tickets">
              <Icon name="ticket" size={15} />
              <span>{t("dashboard.quickTickets")}</span>
            </Link>
            {BILLING_ENABLED && (
              <Link className="button button-primary" to="/admin/billing">
                <Icon name="invoice" size={15} />
                <span>{t("dashboard.quickBilling")}</span>
              </Link>
            )}
          </div>
        }
      />

      <div className="stats-grid">
        <StatCard
          label={t("dashboard.inventory")}
          value={data.stats.inventory}
          note={t("dashboard.inventoryNote")}
          icon="server"
          tone="blue"
        />
        <StatCard
          label={t("dashboard.cabinets")}
          value={data.stats.cabinets}
          note={t("dashboard.cabinetsNote")}
          icon="rack"
          tone="slate"
        />
        <StatCard
          label={t("dashboard.activeTickets")}
          value={data.stats.activeTickets}
          note={t("dashboard.ticketsNote")}
          icon="ticket"
          tone="amber"
        />
        <StatCard
          label={t("dashboard.rackUsage")}
          value={`${data.stats.rackUsage}%`}
          note={t("dashboard.rackUsageNote")}
          icon="activity"
          tone="green"
        />
      </div>

      <section className="dashboard-attention-bar" aria-label={t("dashboard.attentionLabel")}>
        <Link className="attention-chip" to="/admin/approvals">
          <span className="attention-dot tone-amber-dot" aria-hidden="true" />
          <span>
            <strong>{approvals.loading ? "…" : pendingApprovals.length}</strong> {t("dashboard.approvalWaiting")}
          </span>
        </Link>
        <Link className="attention-chip" to="/admin/arrivals">
          <span className="attention-dot tone-blue-dot" aria-hidden="true" />
          <span>
            <strong>{arrivals.loading ? "…" : pendingArrivals.length}</strong> {t("dashboard.arrivalsWaiting")}
          </span>
        </Link>
        <Link className="attention-chip" to="/admin/tickets">
          <span className="attention-dot tone-amber-dot" aria-hidden="true" />
          <span>
            <strong>{data.stats.activeTickets}</strong> {t("dashboard.ticketsActive")}
          </span>
        </Link>
        {BILLING_ENABLED && (
          <Link className="attention-chip" to="/admin/invoices">
            <span className="attention-dot tone-green-dot" aria-hidden="true" />
            <span>
              <strong>{legacyInvoices.loading ? "…" : legacyUnpaid.length}</strong> {t("dashboard.invoicesOpen")}{" "}
              ({formatMoney(legacyUnpaidTotal)})
            </span>
          </Link>
        )}
      </section>

      <div className="dashboard-columns">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">{t("dashboard.rackKicker")}</span>
              <h2>{t("dashboard.rackTitle")}</h2>
            </div>
            <Link className="text-link" to="/admin/cabinets">
              {t("dashboard.manageCabinets")} →
            </Link>
          </div>
          {cabinets.loading ? (
            <div className="loading-inline">
              <TableSkeleton rows={3} columns={2} />
            </div>
          ) : cabinetList.length ? (
            <div className="stack-list rack-meter-list">
              {cabinetList.slice(0, 5).map((cab) => {
                const pct = cab.totalU ? Math.min(100, Math.round((cab.usedU / cab.totalU) * 100)) : 0;
                const fillClass = pct >= 85 ? "fill-high" : pct >= 65 ? "fill-mid" : "";
                return (
                  <div className="rack-meter-row" key={cab.id}>
                    <div className="rack-meter-meta">
                      <strong>{cab.name}</strong>
                      <span>
                        {cab.usedU}/{cab.totalU}U ({pct}%)
                      </span>
                    </div>
                    <div className="rack-units" aria-label={`${t("dashboard.capacityLabel")} ${cab.name} ${pct}%`}>
                      <span className={`rack-fill ${fillClass}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState title={t("dashboard.emptyCabinets")} icon="rack" />
          )}
        </section>

        {BILLING_ENABLED && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">{t("dashboard.financeKicker")}</span>
              <h2>{t("dashboard.billingTitle")}</h2>
            </div>
            <Link className="text-link" to="/admin/billing">
              {t("dashboard.openBilling")} →
            </Link>
          </div>
          <div className="billing-overview-body">
            {billingSummary.loading ? (
              <TableSkeleton rows={3} columns={2} />
            ) : billingData ? (
              <div className="billing-kpi-mini-grid">
                <div className="billing-mini-card">
                  <span>{t("dashboard.billingCustomers")}</span>
                  <strong>{billingData.active_customers ?? 0}</strong>
                </div>
                <div className="billing-mini-card">
                  <span>{t("dashboard.billingSubscriptions")}</span>
                  <strong>{billingData.active_subscriptions ?? 0}</strong>
                </div>
                <div className="billing-mini-card">
                  <span>{t("dashboard.billingOutstanding")}</span>
                  <strong>{formatMoney(billingData.outstanding_idr ?? 0)}</strong>
                </div>
                <div className="billing-mini-card">
                  <span>{t("dashboard.billingPaid")}</span>
                  <strong>{formatMoney(billingData.total_paid_idr ?? 0)}</strong>
                </div>
              </div>
            ) : (
              <div className="billing-fallback-stack">
                <InlineNotice>{t("dashboard.billingFallback")}</InlineNotice>
                <div className="billing-kpi-mini-grid">
                  <div className="billing-mini-card">
                    <span>{t("dashboard.invoiceOpen")}</span>
                    <strong>{legacyUnpaid.length}</strong>
                  </div>
                  <div className="billing-mini-card">
                    <span>{t("dashboard.invoiceOpenValue")}</span>
                    <strong>{formatMoney(legacyUnpaidTotal)}</strong>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
        )}

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">{t("dashboard.assetKicker")}</span>
              <h2>{t("dashboard.recentMovements")}</h2>
            </div>
            <Link className="text-link" to="/admin/inventory">
              {t("dashboard.openInventory")} →
            </Link>
          </div>
          {data.recentItems.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t("dashboard.deviceHeader")}</th>
                    <th>{t("dashboard.directionHeader")}</th>
                    <th>{t("dashboard.locationHeader")}</th>
                    <th>{t("dashboard.statusHeader")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentItems.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.name}</strong>
                        <small className="cell-sub">{item.serial}</small>
                      </td>
                      <td>{directionLabel(item.direction)}</td>
                      <td>{item.location}</td>
                      <td>
                        <StatusBadge value={item.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title={t("dashboard.emptyMovements")} icon="server" />
          )}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">{t("dashboard.smartHandsKicker")}</span>
              <h2>{t("dashboard.recentTickets")}</h2>
            </div>
            <Link className="text-link" to="/admin/tickets">
              {t("dashboard.allTickets")} →
            </Link>
          </div>
          {data.recentTickets.length ? (
            <div className="stack-list">
              {data.recentTickets.map((ticket) => (
                <div className="list-row" key={ticket.id}>
                  <span className="list-indicator" />
                  <div className="list-row-copy">
                    <strong>{ticket.title}</strong>
                    <small>
                      {ticket.id} · {ticket.client}
                    </small>
                  </div>
                  <StatusBadge value={ticket.status} />
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title={t("dashboard.emptyTickets")} icon="ticket" />
          )}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">{t("dashboard.auditKicker")}</span>
              <h2>{t("dashboard.recentActivity")}</h2>
            </div>
            <Link className="text-link" to="/admin/activity">
              {t("dashboard.activityLog")} →
            </Link>
          </div>
          {data.activity.length ? (
            <div className="stack-list">
              {data.activity.slice(0, 5).map((activity) => (
                <div className="activity-row" key={activity.id}>
                  <span className="activity-marker" />
                  <div>
                    <strong>{translateActivity(activity).action}</strong>
                    <small>{translateActivity(activity).detail}</small>
                  </div>
                  <time>{formatDate(activity.createdAt, true)}</time>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title={t("dashboard.emptyActivity")} icon="activity" />
          )}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">{t("dashboard.reviewKicker")}</span>
              <h2>{t("dashboard.pendingApprovals")}</h2>
            </div>
            <Link className="text-link" to="/admin/approvals">
              {t("dashboard.review")} →
            </Link>
          </div>
          {approvals.loading ? (
            <div className="loading-inline">
              <TableSkeleton rows={2} columns={2} />
            </div>
          ) : approvals.error ? (
            <EmptyState title={approvals.error} icon="alert" />
          ) : pendingApprovals.length ? (
            <div className="stack-list">
              {pendingApprovals.slice(0, 4).map((approval) => (
                <div className="list-row" key={approval.id}>
                  <span className="list-indicator indicator-amber" />
                  <div className="list-row-copy">
                    <strong>{approval.title}</strong>
                    <small>
                      {approval.requester} · {approval.type}
                    </small>
                  </div>
                  <StatusBadge value="Menunggu" />
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title={t("dashboard.emptyApprovals")} icon="approval" />
          )}
        </section>
      </div>
    </>
  );
}
