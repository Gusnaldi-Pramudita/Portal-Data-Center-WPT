import { useMemo, useState } from "react";
import { api, formatDate, formatMoney } from "../../api.js";
import {
  Button,
  ConfirmDialog,
  DataTable,
  ErrorState,
  FormModal,
  PageHeading,
  SearchBox,
  StatCard,
  StatusBadge,
  TableSkeleton,
  useToast
} from "../../components/ui/index.jsx";
import { useAuth } from "../../auth.jsx";
import { useResource } from "../../hooks.js";
import { useT } from "../../i18n.jsx";

export default function InvoicesPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useResource("/api/internal/invoices");
  const { data: users, error: customersError } = useResource("/api/internal/customers");
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [pendingStatusChange, setPendingStatusChange] = useState(null);
  const [busyStatus, setBusyStatus] = useState(false);
  const { Toast, show } = useToast();
  const { t } = useT();

  const allInvoices = data || [];
  const unpaidInvoices = useMemo(() => allInvoices.filter((inv) => inv.status !== "Lunas"), [allInvoices]);
  const paidInvoices = useMemo(() => allInvoices.filter((inv) => inv.status === "Lunas"), [allInvoices]);
  const unpaidTotal = useMemo(() => unpaidInvoices.reduce((s, inv) => s + Number(inv.amount || 0), 0), [unpaidInvoices]);
  const paidTotal = useMemo(() => paidInvoices.reduce((s, inv) => s + Number(inv.amount || 0), 0), [paidInvoices]);

  const filteredInvoices = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allInvoices.filter((inv) => {
      if (statusFilter !== "all" && inv.status !== statusFilter) return false;
      if (!term) return true;
      return `${inv.id || ""} ${inv.customerName || ""} ${inv.customerEmail || ""} ${inv.description || ""}`
        .toLowerCase()
        .includes(term);
    });
  }, [allInvoices, query, statusFilter]);

  const customers = (users || []).filter((entry) => entry.role === "client");
  const fields = [
    {
      name: "customerEmail",
      label: t("invoices.fieldCustomer"),
      type: "select",
      options: customers.map((customer) => ({ value: customer.email, label: `${customer.name} · ${customer.email}` }))
    },
    { name: "description", label: t("invoices.fieldDescription"), placeholder: t("invoices.fieldDescriptionPlaceholder") },
    { name: "amount", label: t("invoices.fieldAmount"), type: "number", min: 1, step: 1, placeholder: t("invoices.fieldAmountPlaceholder") },
    { name: "dueDate", label: t("invoices.fieldDueDate"), type: "date" }
  ];

  async function create(values) {
    const result = await api("/api/internal/invoices", { method: "POST", body: { ...values, amount: Number(values.amount) } });
    show(result.delivery.message);
    await reload();
  }

  async function confirmUpdatePayment() {
    if (!pendingStatusChange || busyStatus) return;
    setBusyStatus(true);
    try {
      const { invoice, status } = pendingStatusChange;
      const result = await api(`/api/internal/invoices/${encodeURIComponent(invoice.id)}`, {
        method: "PATCH",
        body: { status }
      });
      show(result.notification?.message || t("invoices.updated", { id: invoice.id, status }));
      setPendingStatusChange(null);
      await reload();
    } catch (requestError) {
      show(requestError.message);
    } finally {
      setBusyStatus(false);
    }
  }

  const columns = [
    { key: "id", label: t("invoices.noInvoice") },
    {
      key: "customerName",
      label: t("invoices.customerHeader"),
      render: (row) => (
        <div>
          <strong>{row.customerName}</strong>
          <small className="cell-sub">{row.customerEmail}</small>
        </div>
      )
    },
    { key: "description", label: t("invoices.descriptionHeader") },
    { key: "amount", label: t("invoices.amountHeader"), render: (row) => <strong>{formatMoney(row.amount)}</strong> },
    { key: "dueDate", label: t("invoices.dueHeader"), render: (row) => formatDate(row.dueDate) },
    {
      key: "status",
      label: t("invoices.statusHeader"),
      render: (row) =>
        user.role === "admin" ? (
          <select
            className="table-select"
            aria-label={t("invoices.statusLabel", { id: row.id })}
            value={row.status}
            onChange={(event) => setPendingStatusChange({ invoice: row, status: event.target.value })}
          >
            <option value="Belum dibayar">{t("invoices.unpaid")}</option>
            <option value="Lunas">{t("invoices.paid")}</option>
          </select>
        ) : (
          <StatusBadge value={row.status} />
        )
    },
    {
      key: "pdf",
      label: t("invoices.documentHeader"),
      render: (row) => (
        <a
          className="download-link"
          href={`/api/internal/invoices/${encodeURIComponent(row.id)}/pdf`}
          target="_blank"
          rel="noreferrer"
        >
          {t("invoices.downloadPdf")} ↓
        </a>
      )
    }
  ];

  return (
    <>
      <PageHeading
        eyebrow={t("invoices.pageEyebrow")}
        title={t("invoices.pageTitle")}
        description={t("invoices.pageDescription")}
        action={
          user.role === "admin" ? (
            <Button icon="plus" onClick={() => setCreateOpen(true)}>
              {t("invoices.issueInvoice")}
            </Button>
          ) : null
        }
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label={t("invoices.statTotal")} value={allInvoices.length} note={t("invoices.statTotalNote")} icon="invoice" tone="blue" />
          <StatCard
            label={t("invoices.statUnpaid")}
            value={formatMoney(unpaidTotal)}
            note={t("invoices.statUnpaidNote", { count: unpaidInvoices.length })}
            icon="alert"
            tone="amber"
          />
          <StatCard
            label={t("invoices.statPaid")}
            value={formatMoney(paidTotal)}
            note={t("invoices.statPaidNote", { count: paidInvoices.length })}
            icon="check"
            tone="green"
          />
        </div>
      )}

      {customersError && <ErrorState title={t("invoices.customersError")} message={customersError} />}

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>{t("invoices.listTitle")}</h2>
            <p>
              {t("invoices.listSummary", { filtered: filteredInvoices.length, total: allInvoices.length })}
            </p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label={t("invoices.filterStatus")}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">{t("invoices.allStatus")}</option>
              <option value="Belum dibayar">{t("invoices.unpaid")}</option>
              <option value="Lunas">{t("invoices.paid")}</option>
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder={t("invoices.searchPlaceholder")} />
          </div>
        </div>
        {error ? (
          <ErrorState title={t("invoices.loadError")} message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={5} columns={columns.length} />
        ) : (
          <DataTable columns={columns} rows={filteredInvoices} empty={t("invoices.empty")} />
        )}
      </section>

      <Toast />

      {createOpen && (
        <FormModal title={t("invoices.createTitle")} fields={fields} onClose={() => setCreateOpen(false)} onSubmit={create} />
      )}

      {pendingStatusChange && (
        <ConfirmDialog
          title={t("invoices.confirmTitle")}
          message={t("invoices.confirmMessage", {
            id: pendingStatusChange.invoice.id,
            amount: formatMoney(pendingStatusChange.invoice.amount),
            status: pendingStatusChange.status
          })}
          confirmLabel={t("invoices.confirmConfirm")}
          onConfirm={confirmUpdatePayment}
          onClose={() => setPendingStatusChange(null)}
          busy={busyStatus}
        />
      )}
    </>
  );
}
