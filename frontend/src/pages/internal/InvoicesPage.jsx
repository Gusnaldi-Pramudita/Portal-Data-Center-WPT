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
      label: "Customer",
      type: "select",
      options: customers.map((customer) => ({ value: customer.email, label: `${customer.name} · ${customer.email}` }))
    },
    { name: "description", label: "Deskripsi layanan", placeholder: "Biaya colocation periode ..." },
    { name: "amount", label: "Jumlah (IDR)", type: "number", min: 1, step: 1, placeholder: "2500000" },
    { name: "dueDate", label: "Tanggal jatuh tempo", type: "date" }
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
      show(result.notification?.message || `Status ${invoice.id} diperbarui menjadi ${status}.`);
      setPendingStatusChange(null);
      await reload();
    } catch (requestError) {
      show(requestError.message);
    } finally {
      setBusyStatus(false);
    }
  }

  const columns = [
    { key: "id", label: "NO. INVOICE" },
    {
      key: "customerName",
      label: "CUSTOMER",
      render: (row) => (
        <div>
          <strong>{row.customerName}</strong>
          <small className="cell-sub">{row.customerEmail}</small>
        </div>
      )
    },
    { key: "description", label: "DESKRIPSI" },
    { key: "amount", label: "NILAI", render: (row) => <strong>{formatMoney(row.amount)}</strong> },
    { key: "dueDate", label: "JATUH TEMPO", render: (row) => formatDate(row.dueDate) },
    {
      key: "status",
      label: "STATUS",
      render: (row) =>
        user.role === "admin" ? (
          <select
            className="table-select"
            aria-label={`Status invoice ${row.id}`}
            value={row.status}
            onChange={(event) => setPendingStatusChange({ invoice: row, status: event.target.value })}
          >
            <option value="Belum dibayar">Belum dibayar</option>
            <option value="Lunas">Lunas</option>
          </select>
        ) : (
          <StatusBadge value={row.status} />
        )
    },
    {
      key: "pdf",
      label: "DOKUMEN",
      render: (row) => (
        <a
          className="download-link"
          href={`/api/internal/invoices/${encodeURIComponent(row.id)}/pdf`}
          target="_blank"
          rel="noreferrer"
        >
          Unduh PDF ↓
        </a>
      )
    }
  ];

  return (
    <>
      <PageHeading
        eyebrow="INTERNAL / BILLING PORTAL"
        title="Invoice & keuangan"
        description="Terbitkan tagihan layanan portal dan pantau status pembayaran pelanggan."
        action={
          user.role === "admin" ? (
            <Button icon="plus" onClick={() => setCreateOpen(true)}>
              Terbitkan invoice
            </Button>
          ) : null
        }
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label="Total invoice" value={allInvoices.length} note="Tercatat di portal" icon="invoice" tone="blue" />
          <StatCard
            label="Belum dibayar"
            value={formatMoney(unpaidTotal)}
            note={`${unpaidInvoices.length} invoice menunggu pelunasan`}
            icon="alert"
            tone="amber"
          />
          <StatCard
            label="Total lunas"
            value={formatMoney(paidTotal)}
            note={`${paidInvoices.length} invoice telah lunas`}
            icon="check"
            tone="green"
          />
        </div>
      )}

      {customersError && <ErrorState title="Gagal memuat daftar customer" message={customersError} />}

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>Invoice pelanggan</h2>
            <p>
              Menampilkan {filteredInvoices.length} dari {allInvoices.length} invoice. PDF dibuat otomatis saat diterbitkan.
            </p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label="Filter status invoice"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">Semua status</option>
              <option value="Belum dibayar">Belum dibayar</option>
              <option value="Lunas">Lunas</option>
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder="Cari invoice, customer, deskripsi..." />
          </div>
        </div>
        {error ? (
          <ErrorState title="Gagal memuat daftar invoice" message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={5} columns={columns.length} />
        ) : (
          <DataTable columns={columns} rows={filteredInvoices} empty="Belum ada invoice yang sesuai dengan filter." />
        )}
      </section>

      <Toast />

      {createOpen && (
        <FormModal title="Terbitkan invoice" fields={fields} onClose={() => setCreateOpen(false)} onSubmit={create} />
      )}

      {pendingStatusChange && (
        <ConfirmDialog
          title="Perbarui status pembayaran?"
          message={`Ubah status invoice ${pendingStatusChange.invoice.id} (${formatMoney(pendingStatusChange.invoice.amount)}) menjadi "${pendingStatusChange.status}"?`}
          confirmLabel="Ya, perbarui status"
          onConfirm={confirmUpdatePayment}
          onClose={() => setPendingStatusChange(null)}
          busy={busyStatus}
        />
      )}
    </>
  );
}
