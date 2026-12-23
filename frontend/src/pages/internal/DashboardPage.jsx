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

function useOptionalResource(path) {
  const [state, setState] = useState({ data: null, loading: true, error: "" });

  useEffect(() => {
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
  }, [path]);

  return state;
}

export default function DashboardPage() {
  const { data, loading, error, reload } = useResource("/api/internal/dashboard");
  const approvals = useOptionalResource("/api/internal/approvals");
  const cabinets = useOptionalResource("/api/internal/cabinets");
  const arrivals = useOptionalResource("/api/internal/arrivals");
  const legacyInvoices = useOptionalResource("/api/internal/invoices");
  const billingSummary = useOptionalResource("/api/internal/billing/summary");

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
        eyebrow="OVERVIEW / INTERNAL OPERATIONS"
        title="Ringkasan Operasional Data Center"
        description="Pantau kapasitas infrastruktur, pergerakan aset, tiket Smart Hands, persetujuan, dan ringkasan billing secara real-time."
        action={
          <div className="dashboard-quick-actions">
            <Link className="button button-secondary" to="/admin/inventory">
              <Icon name="server" size={15} />
              <span>Inventaris</span>
            </Link>
            <Link className="button button-secondary" to="/admin/tickets">
              <Icon name="ticket" size={15} />
              <span>Smart Hands</span>
            </Link>
            <Link className="button button-primary" to="/admin/billing">
              <Icon name="invoice" size={15} />
              <span>Billing Laravel</span>
            </Link>
          </div>
        }
      />

      <div className="stats-grid">
        <StatCard
          label="Perangkat tersimpan"
          value={data.stats.inventory}
          note="Aset aktif di Data Center"
          icon="server"
          tone="blue"
        />
        <StatCard
          label="Rak kabinet"
          value={data.stats.cabinets}
          note="Kabinet operasional terdaftar"
          icon="rack"
          tone="slate"
        />
        <StatCard
          label="Tiket aktif"
          value={data.stats.activeTickets}
          note="Menunggu tindak lanjut tim"
          icon="ticket"
          tone="amber"
        />
        <StatCard
          label="Pemakaian kapasitas"
          value={`${data.stats.rackUsage}%`}
          note="Akumulasi unit U terpakai"
          icon="activity"
          tone="green"
        />
      </div>

      <section className="dashboard-attention-bar" aria-label="Item memerlukan perhatian">
        <Link className="attention-chip" to="/admin/approvals">
          <span className="attention-dot tone-amber-dot" aria-hidden="true" />
          <span>
            <strong>{approvals.loading ? "…" : pendingApprovals.length}</strong> Approval menunggu
          </span>
        </Link>
        <Link className="attention-chip" to="/admin/arrivals">
          <span className="attention-dot tone-blue-dot" aria-hidden="true" />
          <span>
            <strong>{arrivals.loading ? "…" : pendingArrivals.length}</strong> Kedatangan DC menunggu
          </span>
        </Link>
        <Link className="attention-chip" to="/admin/tickets">
          <span className="attention-dot tone-amber-dot" aria-hidden="true" />
          <span>
            <strong>{data.stats.activeTickets}</strong> Tiket Smart Hands aktif
          </span>
        </Link>
        <Link className="attention-chip" to="/admin/invoices">
          <span className="attention-dot tone-green-dot" aria-hidden="true" />
          <span>
            <strong>{legacyInvoices.loading ? "…" : legacyUnpaid.length}</strong> Invoice portal terbuka (
            {formatMoney(legacyUnpaidTotal)})
          </span>
        </Link>
      </section>

      <div className="dashboard-columns">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">INFRASTRUKTUR & KAPASITAS</span>
              <h2>Utilisasi rak kabinet</h2>
            </div>
            <Link className="text-link" to="/admin/cabinets">
              Kelola kabinet →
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
                    <div className="rack-units" aria-label={`Kapasitas ${cab.name} ${pct}%`}>
                      <span className={`rack-fill ${fillClass}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState title="Belum ada data rak kabinet." icon="rack" />
          )}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">KEUANGAN & LANGGANAN</span>
              <h2>Ringkasan billing</h2>
            </div>
            <Link className="text-link" to="/admin/billing">
              Buka Billing Laravel →
            </Link>
          </div>
          <div className="billing-overview-body">
            {billingSummary.loading ? (
              <TableSkeleton rows={3} columns={2} />
            ) : billingData ? (
              <div className="billing-kpi-mini-grid">
                <div className="billing-mini-card">
                  <span>Pelanggan aktif</span>
                  <strong>{billingData.active_customers ?? 0}</strong>
                </div>
                <div className="billing-mini-card">
                  <span>Langganan aktif</span>
                  <strong>{billingData.active_subscriptions ?? 0}</strong>
                </div>
                <div className="billing-mini-card">
                  <span>Total piutang</span>
                  <strong>{formatMoney(billingData.outstanding_idr ?? 0)}</strong>
                </div>
                <div className="billing-mini-card">
                  <span>Total terbayar</span>
                  <strong>{formatMoney(billingData.total_paid_idr ?? 0)}</strong>
                </div>
              </div>
            ) : (
              <div className="billing-fallback-stack">
                <InlineNotice>
                  Layanan Billing Laravel belum terhubung pada environment ini. Menampilkan ringkasan invoice portal aktif:
                </InlineNotice>
                <div className="billing-kpi-mini-grid">
                  <div className="billing-mini-card">
                    <span>Invoice terbuka</span>
                    <strong>{legacyUnpaid.length}</strong>
                  </div>
                  <div className="billing-mini-card">
                    <span>Nilai terbuka</span>
                    <strong>{formatMoney(legacyUnpaidTotal)}</strong>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">ASET & LOGISTIK</span>
              <h2>Pergerakan terbaru</h2>
            </div>
            <Link className="text-link" to="/admin/inventory">
              Buka inventaris →
            </Link>
          </div>
          {data.recentItems.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>PERANGKAT</th>
                    <th>ARAH</th>
                    <th>LOKASI</th>
                    <th>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentItems.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.name}</strong>
                        <small className="cell-sub">{item.serial}</small>
                      </td>
                      <td>{item.direction}</td>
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
            <EmptyState title="Belum ada aktivitas inventaris." icon="server" />
          )}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">SMART HANDS</span>
              <h2>Tiket terbaru</h2>
            </div>
            <Link className="text-link" to="/admin/tickets">
              Semua tiket →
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
            <EmptyState title="Belum ada tiket Smart Hands." icon="ticket" />
          )}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">AUDIT & KEAMANAN</span>
              <h2>Aktivitas terbaru</h2>
            </div>
            <Link className="text-link" to="/admin/activity">
              Log aktivitas →
            </Link>
          </div>
          {data.activity.length ? (
            <div className="stack-list">
              {data.activity.slice(0, 5).map((activity) => (
                <div className="activity-row" key={activity.id}>
                  <span className="activity-marker" />
                  <div>
                    <strong>{activity.action}</strong>
                    <small>{activity.detail}</small>
                  </div>
                  <time>{formatDate(activity.createdAt, true)}</time>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="Belum ada aktivitas audit." icon="activity" />
          )}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">KEBUTUHAN REVIEW</span>
              <h2>Approval menunggu</h2>
            </div>
            <Link className="text-link" to="/admin/approvals">
              Tinjau →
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
            <EmptyState title="Tidak ada approval yang menunggu." icon="approval" />
          )}
        </section>
      </div>
    </>
  );
}
