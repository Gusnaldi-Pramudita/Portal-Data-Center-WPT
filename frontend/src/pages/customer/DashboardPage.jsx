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

export default function CustomerDashboardPage() {
  const { user } = useAuth();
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
  const statCount = [permissions.servers, permissions.tickets, permissions.invoices, permissions.arrivalRequests].filter(
    Boolean
  ).length;

  return (
    <>
      <PageHeading
        eyebrow="CUSTOMER / OVERVIEW"
        title={`Selamat datang, ${user.name.split(" ")[0]}`}
        description="Ringkasan layanan Data Center yang diizinkan untuk akun perusahaan Anda."
        action={
          <div className="dashboard-quick-actions">
            {permissions.requestSmartHands && (
              <Link className="button button-primary" to="/portal/tickets">
                <Icon name="ticket" size={15} />
                <span>Request Smart Hands</span>
              </Link>
            )}
            {permissions.invoices && (
              <Link className="button button-secondary" to="/portal/billing">
                <Icon name="invoice" size={15} />
                <span>Invoice & Tagihan</span>
              </Link>
            )}
          </div>
        }
      />

      {statCount > 0 && (
        <div className="stats-grid customer-stats" style={{ "--customer-stat-count": statCount }}>
          {permissions.servers && (
            <StatCard label="Server terdaftar" value={data.stats.servers} note="Layanan aktif" icon="server" tone="blue" />
          )}
          {permissions.tickets && (
            <StatCard label="Tiket aktif" value={data.stats.activeTickets} note="Sedang ditangani WPT" icon="ticket" tone="amber" />
          )}
          {permissions.invoices && (
            <StatCard label="Tagihan terbuka" value={data.stats.unpaidInvoices} note="Perlu ditindaklanjuti" icon="invoice" tone="slate" />
          )}
          {permissions.arrivalRequests && (
            <StatCard label="Kedatangan menunggu" value={data.stats.arrivalRequests} note="Permintaan kunjungan" icon="users" tone="green" />
          )}
        </div>
      )}

      <div className="dashboard-columns customer-columns">
        {permissions.servers && (
          <section className="panel">
            <div className="panel-heading">
              <div>
                <span className="panel-kicker">INFRASTRUKTUR SAYA</span>
                <h2>Server terdaftar</h2>
              </div>
              <Link className="text-link" to="/portal/servers">
                Semua server →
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
                <span className="panel-kicker">SMART HANDS</span>
                <h2>Riwayat tiket</h2>
              </div>
              <Link className="text-link" to="/portal/tickets">
                Semua tiket →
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
              <EmptyState title="Belum ada tiket layanan." icon="ticket" />
            )}
          </section>
        )}

        {permissions.invoices && (
          <section className="panel">
            <div className="panel-heading">
              <div>
                <span className="panel-kicker">BILLING</span>
                <h2>Invoice terbaru</h2>
              </div>
              <Link className="text-link" to="/portal/billing">
                Buka tagihan →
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
                        {invoice.description} · jatuh tempo {formatDate(invoice.dueDate)}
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
              <EmptyState title="Belum ada invoice yang diterbitkan." icon="invoice" />
            )}
          </section>
        )}

        {permissions.arrivalRequests && (
          <section className="panel">
            <div className="panel-heading">
              <div>
                <span className="panel-kicker">AKSES DATA CENTER</span>
                <h2>Permintaan kedatangan</h2>
              </div>
              <Link className="text-link" to="/portal/arrivals">
                Kelola kedatangan →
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
              <EmptyState title="Belum ada permintaan kedatangan." icon="users" />
            )}
          </section>
        )}

        {permissions.requestSmartHands && (
          <section className="panel customer-help-panel">
            <span className="panel-kicker">BUTUH BANTUAN OPERASIONAL?</span>
            <h2>Tim WPT siap membantu.</h2>
            <p>Buat request Smart Hands untuk tindakan operasional pada server Anda.</p>
            <Link className="button button-primary" to="/portal/tickets">
              Buat permintaan
            </Link>
          </section>
        )}

        {permissions.manageStaff && (
          <section className="panel customer-help-panel">
            <span className="panel-kicker">AKUN PERUSAHAAN</span>
            <h2>Atur akses staff Anda.</h2>
            <p>Tambahkan akun kolega dengan akses yang dibatasi sesuai kebutuhan.</p>
            <Link className="button button-secondary" to="/portal/staff">
              Kelola akun staff
            </Link>
          </section>
        )}

        {statCount === 0 && !permissions.requestSmartHands && !permissions.manageStaff && (
          <section className="panel customer-help-panel">
            <span className="panel-kicker">AKSES CUSTOMER</span>
            <h2>Belum ada modul yang diaktifkan.</h2>
            <p>Hubungi administrator WPT untuk mengatur akses akun Anda.</p>
          </section>
        )}
      </div>
    </>
  );
}
