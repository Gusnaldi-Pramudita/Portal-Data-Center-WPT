import { useMemo, useState } from "react";
import { formatDate, formatMoney } from "../../api.js";
import {
  Button,
  DataTable,
  ErrorState,
  InlineNotice,
  Modal,
  PageHeading,
  SearchBox,
  StatCard,
  StatusBadge,
  TableSkeleton
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { useT } from "../../i18n.jsx";

export default function BillingPage() {
  const { t } = useT();
  const { data, loading, error, reload } = useResource("/api/customer/invoices");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("Semua");
  const [detailInvoice, setDetailInvoice] = useState(null);

  const allInvoices = data || [];
  const unpaidInvoices = useMemo(() => allInvoices.filter((inv) => inv.status !== "Lunas"), [allInvoices]);
  const paidInvoices = useMemo(() => allInvoices.filter((inv) => inv.status === "Lunas"), [allInvoices]);
  const totalOutstanding = useMemo(
    () => unpaidInvoices.reduce((total, invoice) => total + Number(invoice.amount || 0), 0),
    [unpaidInvoices]
  );
  const totalPaid = useMemo(
    () => paidInvoices.reduce((total, invoice) => total + Number(invoice.amount || 0), 0),
    [paidInvoices]
  );

  const filteredInvoices = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allInvoices.filter((inv) => {
      if (statusFilter !== "Semua" && inv.status !== statusFilter) return false;
      if (!term) return true;
      return `${inv.id || ""} ${inv.description || ""}`.toLowerCase().includes(term);
    });
  }, [allInvoices, query, statusFilter]);

  const statusFilters = [
    { value: "Semua", label: t("custBilling.filterAll") },
    { value: "Belum dibayar", label: t("custBilling.filterUnpaid") },
    { value: "Lunas", label: t("custBilling.filterPaid") }
  ];

  const columns = [
    { key: "id", label: t("custBilling.noInvoice") },
    { key: "description", label: t("custBilling.service") },
    { key: "issuedAt", label: t("custBilling.issued"), render: (row) => formatDate(row.issuedAt) },
    { key: "dueDate", label: t("custBilling.due"), render: (row) => formatDate(row.dueDate) },
    { key: "amount", label: t("custBilling.total"), render: (row) => <strong>{formatMoney(row.amount)}</strong> },
    { key: "status", label: t("custBilling.status"), render: (row) => <StatusBadge value={row.status} /> },
    {
      key: "actions",
      label: t("custBilling.docs"),
      render: (row) => (
        <div className="button-row">
          <Button type="button" variant="secondary" onClick={() => setDetailInvoice(row)}>
            {t("custBilling.detail")}
          </Button>
          <a
            className="download-link"
            href={`/api/customer/invoices/${encodeURIComponent(row.id)}/pdf`}
            target="_blank"
            rel="noreferrer"
          >
            {t("custBilling.pdf")} ↓
          </a>
        </div>
      )
    }
  ];

  return (
    <>
      <PageHeading
        eyebrow={t("custBilling.pageEyebrow")}
        title={t("custBilling.pageTitle")}
        description={t("custBilling.pageDescription")}
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard
            label={t("custBilling.statOpen")}
            value={formatMoney(totalOutstanding)}
            note={t("custBilling.statOpenNote", { count: unpaidInvoices.length })}
            icon="alert"
            tone="amber"
          />
          <StatCard
            label={t("custBilling.statPaid")}
            value={formatMoney(totalPaid)}
            note={t("custBilling.statPaidNote", { count: paidInvoices.length })}
            icon="check"
            tone="green"
          />
          <StatCard
            label={t("custBilling.statTotal")}
            value={allInvoices.length}
            note={t("custBilling.statTotalNote")}
            icon="invoice"
            tone="blue"
          />
        </div>
      )}

      <div style={{ marginBottom: "16px" }}>
        <InlineNotice>{t("custBilling.notice")}</InlineNotice>
      </div>

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>{t("custBilling.listTitle")}</h2>
            <p>
              {t("custBilling.listSummary", { filtered: filteredInvoices.length, total: allInvoices.length })}
            </p>
          </div>
          <div className="toolbar-controls">
            <div className="filter-buttons" role="group" aria-label={t("custBilling.filterStatus")}>
              {statusFilters.map((value) => (
                <button
                  key={value.value}
                  type="button"
                  className={statusFilter === value.value ? "filter-active" : ""}
                  onClick={() => setStatusFilter(value.value)}
                >
                  {value.label}
                </button>
              ))}
            </div>
            <SearchBox value={query} onChange={setQuery} placeholder={t("custBilling.searchPlaceholder")} />
          </div>
        </div>

        {error ? (
          <ErrorState title={t("custBilling.loadError")} message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={4} columns={columns.length} />
        ) : (
          <DataTable
            columns={columns}
            rows={filteredInvoices}
            empty={t("custBilling.empty")}
          />
        )}
      </section>

      {detailInvoice && (
        <Modal title={t("custBilling.modalTitle", { id: detailInvoice.id })} onClose={() => setDetailInvoice(null)}>
          <div className="detail-stack">
            <div className="detail-header-row">
              <div>
                <strong>{detailInvoice.id}</strong>
                <div className="cell-sub">{detailInvoice.description}</div>
              </div>
              <StatusBadge value={detailInvoice.status} />
            </div>
            <dl className="detail-kv-grid">
              <div>
                <dt>{t("custBilling.issuedLabel")}</dt>
                <dd>{formatDate(detailInvoice.issuedAt)}</dd>
              </div>
              <div>
                <dt>{t("custBilling.dueLabel")}</dt>
                <dd>{formatDate(detailInvoice.dueDate)}</dd>
              </div>
              <div>
                <dt>{t("custBilling.statusLabel")}</dt>
                <dd>{detailInvoice.status}</dd>
              </div>
              <div>
                <dt>{t("custBilling.totalLabel")}</dt>
                <dd>{formatMoney(detailInvoice.amount)}</dd>
              </div>
            </dl>
            <div className="financial-summary-box">
              <div className="financial-total-row">
                <span>{t("custBilling.financialTotal")}</span>
                <strong>{formatMoney(detailInvoice.amount)}</strong>
              </div>
            </div>
            <div className="modal-actions">
              <Button type="button" variant="secondary" onClick={() => setDetailInvoice(null)}>
                {t("custBilling.close")}
              </Button>
              <a
                className="button button-primary"
                href={`/api/customer/invoices/${encodeURIComponent(detailInvoice.id)}/pdf`}
                target="_blank"
                rel="noreferrer"
              >
                {t("custBilling.downloadPdf")} ↓
              </a>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
