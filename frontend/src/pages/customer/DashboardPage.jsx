import { Link } from "react-router-dom";
import { formatDate, formatMoney } from "../../api.js";
import {
  DashboardSkeleton,
  EmptyState,
  ErrorState,
  Icon,
  PageHeading,
  StatCard,
  StatusBadge
} from "../../components/ui/index.jsx";
import { useAuth } from "../../auth.jsx";
import { useResource } from "../../hooks.js";
import { useT } from "../../i18n.jsx";
import { BILLING_ENABLED } from "../../config.js";

export default function CustomerDashboardPage() {
  const { user } = useAuth();
  const { t } = useT();
  const { data, loading, error, reload } = useResource("/api/customer/dashboard");

  if (loading) return <DashboardSkeleton />;
  if (error) {
    return (
      <ErrorState
        title="Gagal memuat ringkasan layanan"
        message={error}
        onRetry={reload}
      />
    );
  }

  const permissions = data.permissions;
  const statCount = [permissions.servers, permissions.tickets, BILLING_ENABLED && permissions.invoices, permissions.arrivalRequests].filter(
    Boolean
  ).length;

  return (
    <>
      <PageHeading
        eyebrow={t("customerDashboard.pageEyebrow")}
        title={t("customerDashboard.welcome", { name: user.name.split(" ")[0] })}
        description={t("customerDashboard.pageDescription")}
        action={
          <div className="dashboard-quick-actions">
            {permissions.requestSmartHands && (
              <Link className="button button-primary" to="/portal/tickets">
                <Icon name="ticket" size={15} />
                <span>{t("customerDashboard.quickRequest")}</span>
              </Link>
            )}
            {BILLING_ENABLED && permissions.invoices && (
              <Link className="button button-secondary" to="/portal/billing">
                <Icon name="invoice" size={15} />
                <span>{t("customerDashboard.quickInvoices")}</span>
              </Link>
            )}
          </div>
        }
      />

      {statCount > 0 && (
        <div className="stats-grid customer-stats" style={{ "--customer-stat-count": statCount }}>
          {permissions.servers && (
            <StatCard label={t("customerDashboard.servers")} value={data.stats.servers} note={t("customerDashboard.serversNote")} icon="server" tone="blue" />
          )}
          {permissions.tickets && (
            <StatCard label={t("customerDashboard.tickets")} value={data.stats.activeTickets} note={t("customerDashboard.ticketsNote")} icon="ticket" tone="amber" />
          )}
          {BILLING_ENABLED && permissions.invoices && (
            <StatCard label={t("customerDashboard.invoices")} value={data.stats.unpaidInvoices} note={t("customerDashboard.invoicesNote")} icon="invoice" tone="slate" />
          )}
          {permissions.arrivalRequests && (
            <StatCard label={t("customerDashboard.arrivals")} value={data.stats.arrivalRequests} note={t("customerDashboard.arrivalsNote")} icon="users" tone="green" />
          )}
        </div>
      )}

      <div className="dashboard-columns customer-columns">
        {permissions.servers && (
          <section className="panel">
            <div className="panel-heading">
              <div>
                <span className="panel-kicker">{t("customerDashboard.infrastructureKicker")}</span>
                <h2>{t("customerDashboard.serversTitle")}</h2>
              </div>
              <Link className="text-link" to="/portal/servers">
                {t("customerDashboard.allServers")} →
              </Link>
            </div>
            {data.servers.length ? (
              <div className="server-list">
                {data.servers.map((server) => (
                  <div className="server-card-row" key={server.id}>
                    <span className="server-icon">
                      <Icon name="server" size={16} />
                    </span>
                    <div>
                      <strong>{server.hostname}</strong>
                      <small>
                        {server.service} · {server.location}
                      </small>
                    </div>
                    <StatusBadge value={server.status} />
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="Belum ada server yang dikaitkan dengan akun Anda." icon="server" />
            )}
          </section>
        )}

        {permissions.tickets && (
          <section className="panel">
            <div className="panel-heading">
              <div>
                <span className="panel-kicker">{t("customerDashboard.smartHandsKicker")}</span>
                <h2>{t("customerDashboard.ticketHistory")}</h2>
              </div>
              <Link className="text-link" to="/portal/tickets">
                {t("customerDashboard.allTickets")} →
              </Link>
            </div>
            {data.tickets.length ? (
              <div className="stack-list">
                {data.tickets.map((ticket) => (
                  <div className="list-row" key={ticket.id}>
                    <span className="list-indicator" />
                    <div className="list-row-copy">
                      <strong>{ticket.title}</strong>
                      <small>
                        {ticket.id} · {formatDate(ticket.updatedAt)}
                      </small>
                    </div>
                    <StatusBadge value={ticket.status} />
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title={t("customerDashboard.emptyTickets")} icon="ticket" />
            )}
          </section>
        )}

        {BILLING_ENABLED && permissions.invoices && (
          <section className="panel">
            <div className="panel-heading">
              <div>
                <span className="panel-kicker">{t("customerDashboard.billingKicker")}</span>
                <h2>{t("customerDashboard.recentInvoices")}</h2>
              </div>
              <Link className="text-link" to="/portal/billing">
                {t("customerDashboard.openBilling")} →
              </Link>
            </div>
            {data.invoices.length ? (
              <div className="stack-list">
                {data.invoices.map((invoice) => (
                  <div className="list-row" key={invoice.id}>
                    <span className="invoice-mini-icon">Rp</span>
                    <div className="list-row-copy">
                      <strong>{invoice.id}</strong>
                      <small>
                        {invoice.description} · {t("customerDashboard.dueLabel")} {formatDate(invoice.dueDate)}
                      </small>
                    </div>
                    <div className="list-row-end">
                      <strong>{formatMoney(invoice.amount)}</strong>
                      <StatusBadge value={invoice.status} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title={t("customerDashboard.emptyInvoices")} icon="invoice" />
            )}
          </section>
        )}

        {permissions.arrivalRequests && (
          <section className="panel">
            <div className="panel-heading">
              <div>
                <span className="panel-kicker">{t("customerDashboard.accessKicker")}</span>
                <h2>{t("customerDashboard.arrivalRequests")}</h2>
              </div>
              <Link className="text-link" to="/portal/arrivals">
                {t("customerDashboard.manageArrivals")} →
              </Link>
            </div>
            {data.arrivals.length ? (
              <div className="stack-list">
                {data.arrivals.map((arrival) => (
                  <div className="list-row" key={arrival.id}>
                    <span className="list-indicator" />
                    <div className="list-row-copy">
                      <strong>{arrival.visitorName}</strong>
                      <small>
                        {arrival.id} · {formatDate(arrival.visitAt, true)}
                      </small>
                    </div>
                    <StatusBadge value={arrival.status} />
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title={t("customerDashboard.emptyArrivals")} icon="users" />
            )}
          </section>
        )}

        {permissions.requestSmartHands && (
          <section className="panel customer-help-panel">
            <span className="panel-kicker">{t("customerDashboard.helpKicker")}</span>
            <h2>{t("customerDashboard.helpTitle")}</h2>
            <p>{t("customerDashboard.helpText")}</p>
            <Link className="button button-primary" to="/portal/tickets">
              {t("customerDashboard.createRequest")}
            </Link>
          </section>
        )}

        {permissions.manageStaff && (
          <section className="panel customer-help-panel">
            <span className="panel-kicker">{t("customerDashboard.staffKicker")}</span>
            <h2>{t("customerDashboard.staffTitle")}</h2>
            <p>{t("customerDashboard.staffText")}</p>
            <Link className="button button-secondary" to="/portal/staff">
              {t("customerDashboard.manageStaffLink")}
            </Link>
          </section>
        )}

        {statCount === 0 && !permissions.requestSmartHands && !permissions.manageStaff && (
          <section className="panel customer-help-panel">
            <span className="panel-kicker">{t("customerDashboard.noModulesKicker")}</span>
            <h2>{t("customerDashboard.noModulesTitle")}</h2>
            <p>{t("customerDashboard.noModulesText")}</p>
          </section>
        )}
      </div>
    </>
  );
}
