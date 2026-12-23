import { useCallback, useEffect, useMemo, useState } from "react";
import { api, formatDate, formatMoney } from "../../api.js";
import {
  Button,
  ConfirmDialog,
  DataTable,
  ErrorState,
  FormModal,
  InlineNotice,
  Modal,
  PageHeading,
  SearchBox,
  StatCard,
  StatusBadge,
  TableSkeleton,
  useToast
} from "../../components/ui/index.jsx";

const INVOICE_STATUS_LABELS = {
  draft: "Draf",
  issued: "Diterbitkan",
  partially_paid: "Sebagian",
  paid: "Lunas",
  overdue: "Jatuh Tempo",
  void: "Dibatalkan"
};

const CATEGORY_LABELS = {
  colocation: "Colocation",
  dedicated_server: "Dedicated Server",
  cloud_vps: "Cloud / VPS",
  bandwidth: "Bandwidth",
  addon: "Layanan Tambahan"
};

const CYCLE_LABELS = {
  monthly: "Bulanan",
  quarterly: "Triwulan",
  annual: "Tahunan",
  one_time: "Sekali Bayar"
};

const PAYMENT_METHODS = [
  { value: "bank_transfer", label: "Transfer Bank" },
  { value: "virtual_account", label: "Virtual Account" },
  { value: "manual", label: "Manual / Tunai" }
];

function mapInvoiceStatusLabel(status) {
  return INVOICE_STATUS_LABELS[status] || status;
}

export default function BillingMvpPage() {
  const { Toast, show } = useToast();
  const [tab, setTab] = useState("invoices");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [plans, setPlans] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [invoices, setInvoices] = useState([]);

  const [customerSearch, setCustomerSearch] = useState("");
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("latest");

  const [createCustomerOpen, setCreateCustomerOpen] = useState(false);
  const [createPlanOpen, setCreatePlanOpen] = useState(false);
  const [createSubOpen, setCreateSubOpen] = useState(false);
  const [createInvoiceOpen, setCreateInvoiceOpen] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("bank_transfer");
  const [paymentRef, setPaymentRef] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [busyAction, setBusyAction] = useState(false);
  const [confirmVoidOpen, setConfirmVoidOpen] = useState(false);
  const [confirmPaymentOpen, setConfirmPaymentOpen] = useState(false);

  const [invoiceForm, setInvoiceForm] = useState({
    customer_id: "",
    due_date: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    discount_idr: "0",
    tax_rate_percent: "11",
    status: "issued",
    notes: "",
    items: [{ description: "", service_plan_id: "", quantity: "1", unit_price_idr: "" }]
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [sumRes, custRes, planRes, subRes, invRes] = await Promise.all([
        api("/api/internal/billing/summary"),
        api("/api/internal/billing/customers"),
        api("/api/internal/billing/service-plans"),
        api("/api/internal/billing/subscriptions"),
        api("/api/internal/billing/invoices")
      ]);
      setSummary(sumRes?.data || sumRes || null);
      setCustomers(custRes?.data || []);
      setPlans(planRes?.data || []);
      setSubscriptions(subRes?.data || []);
      setInvoices(invRes?.data || []);
    } catch (err) {
      setError(err.message || "Gagal memuat modul Billing Laravel.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.company_name?.toLowerCase().includes(q) ||
        c.billing_name?.toLowerCase().includes(q) ||
        c.billing_email?.toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    const list = invoices.filter((inv) => {
      if (statusFilter !== "all" && inv.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inv.invoice_number?.toLowerCase().includes(q) ||
        inv.customer?.company_name?.toLowerCase().includes(q) ||
        inv.customer?.billing_email?.toLowerCase().includes(q)
      );
    });
    if (sortBy === "due_asc") {
      return [...list].sort((a, b) => String(a.due_date || "").localeCompare(String(b.due_date || "")));
    }
    if (sortBy === "amount_desc") {
      return [...list].sort((a, b) => Number(b.total_idr || 0) - Number(a.total_idr || 0));
    }
    return list;
  }, [invoices, invoiceSearch, statusFilter, sortBy]);

  async function handleCreateCustomer(values) {
    await api("/api/internal/billing/customers", {
      method: "POST",
      body: {
        company_name: values.company_name,
        billing_name: values.billing_name,
        billing_email: values.billing_email,
        tax_id_npwp: values.tax_id_npwp || null,
        address: values.address || null,
        status: "active"
      }
    });
    show("Pelanggan billing berhasil ditambahkan.");
    await loadAll();
  }

  async function handleCreatePlan(values) {
    await api("/api/internal/billing/service-plans", {
      method: "POST",
      body: {
        code: values.code,
        name: values.name,
        category: values.category,
        unit_label: values.unit_label || "bulan",
        billing_cycle: values.billing_cycle || "monthly",
        base_price_idr: Number(values.base_price_idr),
        description: values.description || null,
        is_active: true
      }
    });
    show("Paket layanan Data Center berhasil ditambahkan.");
    await loadAll();
  }

  async function handleCreateSubscription(values) {
    await api("/api/internal/billing/subscriptions", {
      method: "POST",
      body: {
        customer_id: Number(values.customer_id),
        service_plan_id: Number(values.service_plan_id),
        description: values.description || undefined,
        quantity: Number(values.quantity || 1),
        unit_price_idr: values.unit_price_idr ? Number(values.unit_price_idr) : undefined,
        billing_day: Number(values.billing_day || 1),
        next_billing_date: values.next_billing_date,
        status: "active"
      }
    });
    show("Layanan pelanggan berhasil didaftarkan.");
    await loadAll();
  }

  function addInvoiceItemRow() {
    setInvoiceForm((prev) => ({
      ...prev,
      items: [...prev.items, { description: "", service_plan_id: "", quantity: "1", unit_price_idr: "" }]
    }));
  }

  function removeInvoiceItemRow(index) {
    setInvoiceForm((prev) => ({
      ...prev,
      items: prev.items.length > 1 ? prev.items.filter((_, idx) => idx !== index) : prev.items
    }));
  }

  function updateInvoiceItemRow(index, patch) {
    setInvoiceForm((prev) => ({
      ...prev,
      items: prev.items.map((item, idx) => {
        if (idx !== index) return item;
        const next = { ...item, ...patch };
        if (patch.service_plan_id) {
          const plan = plans.find((p) => String(p.id) === String(patch.service_plan_id));
          if (plan) {
            if (!next.description) next.description = plan.name;
            if (!next.unit_price_idr) next.unit_price_idr = String(plan.base_price_idr);
          }
        }
        return next;
      })
    }));
  }

  async function handleCreateInvoice(event) {
    event.preventDefault();
    if (busyAction) return;
    setBusyAction(true);
    try {
      const payload = {
        customer_id: Number(invoiceForm.customer_id),
        due_date: invoiceForm.due_date,
        discount_idr: Number(invoiceForm.discount_idr || 0),
        tax_rate_percent: Number(invoiceForm.tax_rate_percent || 0),
        status: invoiceForm.status,
        notes: invoiceForm.notes || null,
        items: invoiceForm.items.map((item) => ({
          description: item.description,
          quantity: Number(item.quantity || 1),
          unit_price_idr: Number(item.unit_price_idr || 0)
        }))
      };
      const res = await api("/api/internal/billing/invoices", { method: "POST", body: payload });
      show(`Invoice ${res?.data?.invoice_number || ""} berhasil dibuat.`);
      setCreateInvoiceOpen(false);
      await loadAll();
    } catch (err) {
      show(err.message || "Gagal membuat invoice.");
    } finally {
      setBusyAction(false);
    }
  }

  async function openInvoiceDetail(invoiceId) {
    setDetailLoading(true);
    setSelectedInvoice({ id: invoiceId });
    try {
      const res = await api(`/api/internal/billing/invoices/${invoiceId}`);
      const detail = res?.data || res;
      setSelectedInvoice(detail);
      const due = Math.max(0, Number(detail?.total_idr || 0) - Number(detail?.paid_idr || 0));
      setPaymentAmount(String(due));
      setPaymentRef("");
      setPaymentNotes("");
    } catch (err) {
      show(err.message || "Gagal memuat detail invoice.");
      setSelectedInvoice(null);
    } finally {
      setDetailLoading(false);
    }
  }

  function requestPaymentSubmit(event) {
    event.preventDefault();
    if (!selectedInvoice?.id || busyAction) return;
    setConfirmPaymentOpen(true);
  }

  async function confirmRecordPayment() {
    if (!selectedInvoice?.id || busyAction) return;
    setBusyAction(true);
    try {
      const res = await api(`/api/internal/billing/invoices/${selectedInvoice.id}/payments`, {
        method: "POST",
        body: {
          amount_idr: Number(paymentAmount),
          payment_method: paymentMethod,
          reference_number: paymentRef || null,
          notes: paymentNotes || null
        }
      });
      setSelectedInvoice(res?.invoice || selectedInvoice);
      setConfirmPaymentOpen(false);
      show("Pembayaran manual berhasil dicatat.");
      await loadAll();
    } catch (err) {
      show(err.message || "Gagal mencatat pembayaran.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleStatusTransition(nextStatus) {
    if (!selectedInvoice?.id || busyAction) return;
    setBusyAction(true);
    try {
      const res = await api(`/api/internal/billing/invoices/${selectedInvoice.id}/status`, {
        method: "PATCH",
        body: { status: nextStatus }
      });
      setSelectedInvoice(res?.data || selectedInvoice);
      setConfirmVoidOpen(false);
      show(`Status invoice diperbarui menjadi ${mapInvoiceStatusLabel(nextStatus)}.`);
      await loadAll();
    } catch (err) {
      show(err.message || "Gagal mengubah status invoice.");
    } finally {
      setBusyAction(false);
    }
  }

  const invoiceSubtotalPreview = invoiceForm.items.reduce(
    (sum, item) => sum + Number(item.quantity || 0) * Number(item.unit_price_idr || 0),
    0
  );
  const invoiceDiscountPreview = Math.min(Number(invoiceForm.discount_idr || 0), invoiceSubtotalPreview);
  const invoiceTaxPreview = Math.round(
    ((invoiceSubtotalPreview - invoiceDiscountPreview) * Number(invoiceForm.tax_rate_percent || 0)) / 100
  );
  const invoiceTotalPreview = invoiceSubtotalPreview - invoiceDiscountPreview + invoiceTaxPreview;

  const customerColumns = [
    {
      key: "company_name",
      label: "PERUSAHAAN",
      render: (row) => (
        <div>
          <strong>{row.company_name}</strong>
          <small className="cell-sub">{row.billing_name}</small>
        </div>
      )
    },
    { key: "billing_email", label: "EMAIL BILLING" },
    { key: "tax_id_npwp", label: "NPWP", render: (row) => row.tax_id_npwp || "—" },
    {
      key: "status",
      label: "STATUS",
      render: (row) => <StatusBadge value={row.status === "active" ? "Aktif" : row.status} />
    }
  ];

  const planColumns = [
    { key: "code", label: "KODE" },
    {
      key: "name",
      label: "PAKET LAYANAN",
      render: (row) => (
        <div>
          <strong>{row.name}</strong>
          {row.description && <small className="cell-sub">{row.description}</small>}
        </div>
      )
    },
    {
      key: "category",
      label: "KATEGORI",
      render: (row) => CATEGORY_LABELS[row.category] || row.category
    },
    {
      key: "billing_cycle",
      label: "SIKLUS",
      render: (row) => CYCLE_LABELS[row.billing_cycle] || row.billing_cycle
    },
    {
      key: "base_price_idr",
      label: "TARIF DASAR",
      render: (row) => (
        <span>
          <strong>{formatMoney(row.base_price_idr)}</strong>
          <small className="cell-sub">per {row.unit_label || "unit"}</small>
        </span>
      )
    },
    {
      key: "is_active",
      label: "STATUS",
      render: (row) => <StatusBadge value={row.is_active ? "Aktif" : "Dibatalkan"} />
    }
  ];

  const subscriptionColumns = [
    {
      key: "customer",
      label: "PELANGGAN",
      render: (row) => row.customer?.company_name || `#${row.customer_id}`
    },
    { key: "description", label: "LAYANAN" },
    {
      key: "service_plan",
      label: "PAKET",
      render: (row) =>
        row.service_plan
          ? `${row.service_plan.name} (${CATEGORY_LABELS[row.service_plan.category] || row.service_plan.category})`
          : "—"
    },
    { key: "quantity", label: "QTY" },
    {
      key: "unit_price_idr",
      label: "TARIF / UNIT",
      render: (row) => formatMoney(row.unit_price_idr)
    },
    {
      key: "next_billing_date",
      label: "TAGIHAN BERIKUTNYA",
      render: (row) => formatDate(row.next_billing_date)
    },
    {
      key: "status",
      label: "STATUS",
      render: (row) => <StatusBadge value={row.status === "active" ? "Aktif" : row.status} />
    }
  ];

  const invoiceColumns = [
    { key: "invoice_number", label: "NO. INVOICE" },
    {
      key: "customer",
      label: "PELANGGAN",
      render: (row) => (
        <div>
          <strong>{row.customer?.company_name || "—"}</strong>
          <small className="cell-sub">{row.customer?.billing_email || ""}</small>
        </div>
      )
    },
    { key: "issued_at", label: "DITERBITKAN", render: (row) => formatDate(row.issued_at || row.created_at) },
    { key: "due_date", label: "JATUH TEMPO", render: (row) => formatDate(row.due_date) },
    { key: "total_idr", label: "TOTAL", render: (row) => <strong>{formatMoney(row.total_idr)}</strong> },
    {
      key: "balance_due_idr",
      label: "SISA TAGIHAN",
      render: (row) => formatMoney(Math.max(0, Number(row.total_idr || 0) - Number(row.paid_idr || 0)))
    },
    {
      key: "status",
      label: "STATUS",
      render: (row) => <StatusBadge value={mapInvoiceStatusLabel(row.status)} />
    },
    {
      key: "actions",
      label: "AKSI",
      render: (row) => (
        <div className="button-row">
          <Button variant="secondary" onClick={() => openInvoiceDetail(row.id)}>
            Detail
          </Button>
          <a
            className="download-link"
            href={`/api/internal/billing/invoices/${encodeURIComponent(row.id)}/pdf`}
            target="_blank"
            rel="noreferrer"
          >
            PDF ↓
          </a>
        </div>
      )
    }
  ];

  const unpaidCount =
    (summary?.invoice_counts?.issued || 0) +
    (summary?.invoice_counts?.partially_paid || 0) +
    (summary?.invoice_counts?.overdue || 0);

  return (
    <>
      <PageHeading
        eyebrow="INTERNAL / BILLING LARAVEL"
        title="Billing & Manajemen Invoice"
        description="Kelola pelanggan, katalog layanan Data Center, langganan, invoice multi-item, pencatatan pembayaran manual, dan PDF privat."
        action={
          <div className="dashboard-quick-actions">
            <Button variant="secondary" icon="plus" onClick={() => setCreateCustomerOpen(true)} disabled={Boolean(error)}>
              Pelanggan
            </Button>
            <Button variant="secondary" icon="plus" onClick={() => setCreatePlanOpen(true)} disabled={Boolean(error)}>
              Paket Layanan
            </Button>
            <Button variant="secondary" icon="plus" onClick={() => setCreateSubOpen(true)} disabled={Boolean(error)}>
              Langganan
            </Button>
            <Button icon="plus" onClick={() => setCreateInvoiceOpen(true)} disabled={Boolean(error)}>
              Buat Invoice
            </Button>
          </div>
        }
      />

      {error && (
        <ErrorState
          title="Koneksi Billing Laravel belum tersedia"
          message={`${error} Pastikan BILLING_API_URL dan BILLING_INTERNAL_SECRET sudah dikonfigurasi pada backend Express.`}
          onRetry={loadAll}
        />
      )}

      {summary && (
        <>
          <section className="stats-grid">
            <StatCard
              label="Pelanggan aktif"
              value={summary.active_customers ?? 0}
              note="Akun billing aktif"
              icon="users"
              tone="blue"
            />
            <StatCard
              label="Langganan aktif"
              value={summary.active_subscriptions ?? 0}
              note="Layanan Data Center berjalan"
              icon="grid"
              tone="green"
            />
            <StatCard
              label="Total piutang aktif"
              value={formatMoney(summary.outstanding_idr ?? 0)}
              note={`${unpaidCount} invoice belum lunas`}
              icon="invoice"
              tone="amber"
            />
            <StatCard
              label="Total terbayar"
              value={formatMoney(summary.total_paid_idr ?? 0)}
              note={`${summary.invoice_counts?.overdue ?? 0} invoice jatuh tempo`}
              icon="check"
              tone="green"
            />
          </section>

          <section className="billing-distribution-bar" aria-label="Distribusi status invoice">
            {Object.entries(INVOICE_STATUS_LABELS).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`distribution-pill ${statusFilter === key ? "is-active" : ""}`}
                onClick={() => {
                  setTab("invoices");
                  setStatusFilter((prev) => (prev === key ? "all" : key));
                }}
              >
                <span>{label}</span>
                <strong>{summary.invoice_counts?.[key] ?? 0}</strong>
              </button>
            ))}
          </section>
        </>
      )}

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div className="filter-buttons" role="tablist" aria-label="Modul Billing">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "invoices"}
              className={tab === "invoices" ? "filter-active" : ""}
              onClick={() => setTab("invoices")}
            >
              Invoice ({invoices.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "customers"}
              className={tab === "customers" ? "filter-active" : ""}
              onClick={() => setTab("customers")}
            >
              Pelanggan ({customers.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "subscriptions"}
              className={tab === "subscriptions" ? "filter-active" : ""}
              onClick={() => setTab("subscriptions")}
            >
              Langganan ({subscriptions.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "plans"}
              className={tab === "plans" ? "filter-active" : ""}
              onClick={() => setTab("plans")}
            >
              Paket Layanan ({plans.length})
            </button>
          </div>

          {tab === "invoices" && (
            <div className="toolbar-controls">
              <select
                className="table-select"
                aria-label="Filter status invoice"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">Semua status</option>
                {Object.entries(INVOICE_STATUS_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                className="table-select"
                aria-label="Urutkan invoice"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                <option value="latest">Terbaru</option>
                <option value="due_asc">Jatuh tempo terdekat</option>
                <option value="amount_desc">Nominal tertinggi</option>
              </select>
              <SearchBox value={invoiceSearch} onChange={setInvoiceSearch} placeholder="Cari nomor / pelanggan..." />
            </div>
          )}

          {tab === "customers" && (
            <SearchBox value={customerSearch} onChange={setCustomerSearch} placeholder="Cari nama / PIC / email..." />
          )}
        </div>

        {loading ? (
          <TableSkeleton rows={5} columns={5} />
        ) : tab === "invoices" ? (
          <DataTable columns={invoiceColumns} rows={filteredInvoices} empty="Belum ada invoice billing." />
        ) : tab === "customers" ? (
          <DataTable columns={customerColumns} rows={filteredCustomers} empty="Belum ada pelanggan terdaftar." />
        ) : tab === "subscriptions" ? (
          <DataTable columns={subscriptionColumns} rows={subscriptions} empty="Belum ada layanan pelanggan." />
        ) : (
          <DataTable columns={planColumns} rows={plans} empty="Belum ada paket layanan Data Center." />
        )}
      </section>

      {createCustomerOpen && (
        <FormModal
          title="Tambah Pelanggan Billing"
          onClose={() => setCreateCustomerOpen(false)}
          onSubmit={handleCreateCustomer}
          fields={[
            { name: "company_name", label: "Nama Perusahaan / Pelanggan", placeholder: "PT Contoh Data Center" },
            { name: "billing_name", label: "Nama PIC Billing", placeholder: "Divisi Keuangan" },
            { name: "billing_email", label: "Email Billing", type: "email", placeholder: "billing@contoh.co.id" },
            { name: "tax_id_npwp", label: "NPWP (Opsional)", required: false },
            { name: "address", label: "Alamat Penagihan (Opsional)", type: "textarea", required: false }
          ]}
        />
      )}

      {createPlanOpen && (
        <FormModal
          title="Tambah Paket Layanan Data Center"
          onClose={() => setCreatePlanOpen(false)}
          onSubmit={handleCreatePlan}
          fields={[
            { name: "code", label: "Kode Paket", placeholder: "COLO-10U" },
            { name: "name", label: "Nama Paket", placeholder: "Colocation 10U + 2KW" },
            {
              name: "category",
              label: "Kategori Layanan",
              type: "select",
              options: Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))
            },
            { name: "unit_label", label: "Satuan", placeholder: "rack / server / Mbps / bulan", value: "bulan" },
            {
              name: "billing_cycle",
              label: "Siklus Tagihan",
              type: "select",
              options: Object.entries(CYCLE_LABELS).map(([value, label]) => ({ value, label }))
            },
            { name: "base_price_idr", label: "Harga Dasar (IDR)", type: "number", min: 1, step: 1 },
            { name: "description", label: "Deskripsi (Opsional)", type: "textarea", required: false }
          ]}
        />
      )}

      {createSubOpen && (
        <FormModal
          title="Daftarkan Layanan Pelanggan"
          onClose={() => setCreateSubOpen(false)}
          onSubmit={handleCreateSubscription}
          fields={[
            {
              name: "customer_id",
              label: "Pelanggan",
              type: "select",
              options: customers.map((c) => ({ value: c.id, label: c.company_name }))
            },
            {
              name: "service_plan_id",
              label: "Paket Layanan",
              type: "select",
              options: plans.map((p) => ({
                value: p.id,
                label: `${p.name} (${formatMoney(p.base_price_idr)})`
              }))
            },
            { name: "description", label: "Label Layanan / Rack", placeholder: "Rack A-04 / VPS-01", required: false },
            { name: "quantity", label: "Kuantitas", type: "number", min: 1, step: 1, value: "1" },
            { name: "unit_price_idr", label: "Override Harga Unit IDR (Opsional)", type: "number", min: 1, required: false },
            { name: "billing_day", label: "Tanggal Tagih (1-28)", type: "number", min: 1, max: 28, value: "1" },
            {
              name: "next_billing_date",
              label: "Tanggal Tagihan Berikutnya",
              type: "date",
              value: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
            }
          ]}
        />
      )}

      {createInvoiceOpen && (
        <Modal title="Buat Invoice Baru" onClose={() => setCreateInvoiceOpen(false)}>
          <form className="modal-form" onSubmit={handleCreateInvoice}>
            <label>
              Pelanggan
              <select
                required
                value={invoiceForm.customer_id}
                onChange={(e) => setInvoiceForm((p) => ({ ...p, customer_id: e.target.value }))}
              >
                <option value="">-- Pilih pelanggan --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.company_name}
                  </option>
                ))}
              </select>
            </label>

            <div className="form-grid-3">
              <label>
                Jatuh Tempo
                <input
                  type="date"
                  required
                  value={invoiceForm.due_date}
                  onChange={(e) => setInvoiceForm((p) => ({ ...p, due_date: e.target.value }))}
                />
              </label>
              <label>
                Diskon (IDR)
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={invoiceForm.discount_idr}
                  onChange={(e) => setInvoiceForm((p) => ({ ...p, discount_idr: e.target.value }))}
                />
              </label>
              <label>
                PPN (%)
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={invoiceForm.tax_rate_percent}
                  onChange={(e) => setInvoiceForm((p) => ({ ...p, tax_rate_percent: e.target.value }))}
                />
              </label>
            </div>

            <label>
              Status Awal
              <select
                value={invoiceForm.status}
                onChange={(e) => setInvoiceForm((p) => ({ ...p, status: e.target.value }))}
              >
                <option value="issued">Diterbitkan</option>
                <option value="draft">Draf</option>
              </select>
            </label>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                <strong>Item Layanan</strong>
                <Button type="button" variant="secondary" onClick={addInvoiceItemRow}>
                  + Tambah Item
                </Button>
              </div>
              {invoiceForm.items.map((item, idx) => (
                <div key={idx} className="invoice-item-row">
                  <select
                    aria-label={`Paket layanan item ${idx + 1}`}
                    value={item.service_plan_id}
                    onChange={(e) => updateInvoiceItemRow(idx, { service_plan_id: e.target.value })}
                  >
                    <option value="">Paket (opsional)</option>
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    aria-label={`Deskripsi item ${idx + 1}`}
                    placeholder="Deskripsi item"
                    value={item.description}
                    onChange={(e) => updateInvoiceItemRow(idx, { description: e.target.value })}
                  />
                  <input
                    type="number"
                    min="1"
                    required
                    aria-label={`Kuantitas item ${idx + 1}`}
                    value={item.quantity}
                    onChange={(e) => updateInvoiceItemRow(idx, { quantity: e.target.value })}
                  />
                  <input
                    type="number"
                    min="1"
                    required
                    aria-label={`Harga IDR item ${idx + 1}`}
                    placeholder="Harga IDR"
                    value={item.unit_price_idr}
                    onChange={(e) => updateInvoiceItemRow(idx, { unit_price_idr: e.target.value })}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    aria-label={`Hapus item ${idx + 1}`}
                    onClick={() => removeInvoiceItemRow(idx)}
                  >
                    ×
                  </Button>
                </div>
              ))}
            </div>

            <div className="financial-summary-box">
              <div>
                <span>Subtotal</span>
                <strong>{formatMoney(invoiceSubtotalPreview)}</strong>
              </div>
              <div>
                <span>Diskon</span>
                <strong>- {formatMoney(invoiceDiscountPreview)}</strong>
              </div>
              <div>
                <span>PPN ({invoiceForm.tax_rate_percent || 0}%)</span>
                <strong>{formatMoney(invoiceTaxPreview)}</strong>
              </div>
              <div className="financial-total-row">
                <span>Estimasi Total</span>
                <strong>{formatMoney(invoiceTotalPreview)}</strong>
              </div>
            </div>

            <div className="modal-actions">
              <Button type="button" variant="secondary" onClick={() => setCreateInvoiceOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={busyAction}>
                {busyAction ? "Menyimpan..." : "Simpan Invoice"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {selectedInvoice && (
        <Modal
          title={`Detail Invoice ${selectedInvoice.invoice_number || ""}`}
          onClose={() => setSelectedInvoice(null)}
        >
          {detailLoading ? (
            <TableSkeleton rows={4} columns={3} />
          ) : (
            <div className="detail-stack">
              <div className="detail-header-row">
                <div>
                  <strong>{selectedInvoice.customer?.company_name}</strong>
                  <div className="cell-sub">{selectedInvoice.customer?.billing_email}</div>
                </div>
                <StatusBadge value={mapInvoiceStatusLabel(selectedInvoice.status)} />
              </div>

              <dl className="detail-kv-grid">
                <div>
                  <dt>Tanggal Terbit</dt>
                  <dd>{formatDate(selectedInvoice.issued_at || selectedInvoice.created_at)}</dd>
                </div>
                <div>
                  <dt>Jatuh Tempo</dt>
                  <dd>{formatDate(selectedInvoice.due_date)}</dd>
                </div>
              </dl>

              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>DESKRIPSI</th>
                      <th>QTY</th>
                      <th>HARGA</th>
                      <th>TOTAL</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedInvoice.items || []).map((item) => (
                      <tr key={item.id}>
                        <td>{item.description}</td>
                        <td>{item.quantity}</td>
                        <td>{formatMoney(item.unit_price_idr)}</td>
                        <td>{formatMoney(item.line_total_idr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="financial-summary-box">
                <div>
                  <span>Subtotal</span>
                  <strong>{formatMoney(selectedInvoice.subtotal_idr || 0)}</strong>
                </div>
                <div>
                  <span>Diskon</span>
                  <strong>- {formatMoney(selectedInvoice.discount_idr || 0)}</strong>
                </div>
                <div>
                  <span>PPN</span>
                  <strong>{formatMoney(selectedInvoice.tax_idr || 0)}</strong>
                </div>
                <div>
                  <span>Sudah Dibayar</span>
                  <strong>{formatMoney(selectedInvoice.paid_idr || 0)}</strong>
                </div>
                <div className="financial-total-row">
                  <span>Sisa Tagihan</span>
                  <strong>
                    {formatMoney(Math.max(0, Number(selectedInvoice.total_idr || 0) - Number(selectedInvoice.paid_idr || 0)))}
                  </strong>
                </div>
              </div>

              <div className="button-row" style={{ flexWrap: "wrap", gap: "8px" }}>
                <a
                  className="button button-secondary"
                  href={`/api/internal/billing/invoices/${encodeURIComponent(selectedInvoice.id)}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Unduh PDF Privat ↓
                </a>
                {selectedInvoice.status === "draft" && (
                  <Button variant="primary" disabled={busyAction} onClick={() => handleStatusTransition("issued")}>
                    Terbitkan Invoice
                  </Button>
                )}
                {(selectedInvoice.status === "issued" || selectedInvoice.status === "partially_paid") && (
                  <Button variant="secondary" disabled={busyAction} onClick={() => handleStatusTransition("overdue")}>
                    Tandai Jatuh Tempo
                  </Button>
                )}
                {["draft", "issued", "overdue"].includes(selectedInvoice.status) &&
                  (selectedInvoice.paid_idr || 0) === 0 && (
                    <Button variant="reject" disabled={busyAction} onClick={() => setConfirmVoidOpen(true)}>
                      Batalkan (Void)
                    </Button>
                  )}
              </div>

              {Math.max(0, Number(selectedInvoice.total_idr || 0) - Number(selectedInvoice.paid_idr || 0)) > 0 &&
                !["void", "draft"].includes(selectedInvoice.status) && (
                  <form className="modal-form" onSubmit={requestPaymentSubmit}>
                    <strong>Catat Pembayaran Manual</strong>
                    <div className="form-grid-2">
                      <label>
                        Nominal (IDR)
                        <input
                          type="number"
                          min="1"
                          max={Math.max(0, Number(selectedInvoice.total_idr || 0) - Number(selectedInvoice.paid_idr || 0))}
                          required
                          value={paymentAmount}
                          onChange={(e) => setPaymentAmount(e.target.value)}
                        />
                      </label>
                      <label>
                        Metode
                        <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                          {PAYMENT_METHODS.map((m) => (
                            <option key={m.value} value={m.value}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="form-grid-2">
                      <label>
                        No. Referensi
                        <input placeholder="TRX-..." value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} />
                      </label>
                      <label>
                        Catatan
                        <input placeholder="Opsional" value={paymentNotes} onChange={(e) => setPaymentNotes(e.target.value)} />
                      </label>
                    </div>
                    <Button type="submit" disabled={busyAction}>
                      {busyAction ? "Memproses..." : "Catat Pembayaran"}
                    </Button>
                  </form>
                )}

              {(selectedInvoice.payments || []).length > 0 && (
                <div>
                  <strong style={{ display: "block", marginBottom: "8px", color: "var(--color-ink)" }}>
                    Riwayat Pembayaran
                  </strong>
                  <div className="stack-list" style={{ padding: 0 }}>
                    {selectedInvoice.payments.map((pay) => (
                      <div className="list-row" key={pay.id}>
                        <span className="list-indicator" />
                        <div className="list-row-copy">
                          <strong>{formatMoney(pay.amount_idr)}</strong>
                          <small>
                            {formatDate(pay.paid_at)} · {pay.payment_method}
                            {pay.reference_number ? ` · Ref: ${pay.reference_number}` : ""}
                          </small>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </Modal>
      )}

      {confirmVoidOpen && selectedInvoice && (
        <ConfirmDialog
          title="Batalkan invoice ini?"
          message={`Invoice ${selectedInvoice.invoice_number} akan diubah menjadi Dibatalkan (Void) dan dicatat pada audit log. Tindakan ini tidak dapat dibatalkan.`}
          confirmLabel="Ya, batalkan invoice"
          onConfirm={() => handleStatusTransition("void")}
          onClose={() => setConfirmVoidOpen(false)}
          busy={busyAction}
        />
      )}

      {confirmPaymentOpen && selectedInvoice && (
        <ConfirmDialog
          title="Konfirmasi pencatatan pembayaran"
          message={`Catat pembayaran manual sebesar ${formatMoney(Number(paymentAmount || 0))} untuk invoice ${selectedInvoice.invoice_number}?`}
          confirmLabel="Ya, catat pembayaran"
          onConfirm={confirmRecordPayment}
          onClose={() => setConfirmPaymentOpen(false)}
          busy={busyAction}
        />
      )}

      <Toast />
    </>
  );
}
