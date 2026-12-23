import { useCallback, useEffect, useMemo, useState } from "react";
import { api, formatDate, formatMoney } from "../../api.js";
import {
  Button,
  DataTable,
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
  draft: "Draft",
  issued: "Terbit",
  partially_paid: "Sebagian",
  paid: "Lunas",
  overdue: "Terlambat",
  void: "Batal"
};

const CATEGORY_LABELS = {
  colocation: "Colocation",
  dedicated_server: "Dedicated Server",
  cloud_vps: "Cloud / VPS",
  bandwidth: "Bandwidth",
  addon: "Layanan Tambahan"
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
    return invoices.filter((inv) => {
      if (statusFilter !== "all" && inv.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inv.invoice_number?.toLowerCase().includes(q) ||
        inv.customer?.company_name?.toLowerCase().includes(q) ||
        inv.customer?.billing_email?.toLowerCase().includes(q)
      );
    });
  }, [invoices, invoiceSearch, statusFilter]);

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
      const due = Math.max(0, (detail?.total_idr || 0) - (detail?.paid_idr || 0));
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

  async function handleRecordPayment(event) {
    event.preventDefault();
    if (!selectedInvoice?.id) return;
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
      show("Pembayaran manual berhasil dicatat.");
      await loadAll();
    } catch (err) {
      show(err.message || "Gagal mencatat pembayaran.");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleStatusTransition(nextStatus) {
    if (!selectedInvoice?.id) return;
    setBusyAction(true);
    try {
      const res = await api(`/api/internal/billing/invoices/${selectedInvoice.id}/status`, {
        method: "PATCH",
        body: { status: nextStatus }
      });
      setSelectedInvoice(res?.data || selectedInvoice);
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
    { key: "tax_id_npwp", label: "NPWP", render: (row) => row.tax_id_npwp || "-" },
    {
      key: "status",
      label: "STATUS",
      render: (row) => <StatusBadge value={row.status === "active" ? "Aktif" : row.status} />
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
          : "-"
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
          <strong>{row.customer?.company_name || "-"}</strong>
          <small className="cell-sub">{row.customer?.billing_email || ""}</small>
        </div>
      )
    },
    { key: "total_idr", label: "TOTAL", render: (row) => formatMoney(row.total_idr) },
    {
      key: "balance_due_idr",
      label: "SISA TAGIHAN",
      render: (row) => formatMoney(Math.max(0, (row.total_idr || 0) - (row.paid_idr || 0)))
    },
    { key: "due_date", label: "JATUH TEMPO", render: (row) => formatDate(row.due_date) },
    {
      key: "status",
      label: "STATUS",
      render: (row) => <StatusBadge value={mapInvoiceStatusLabel(row.status)} />
    },
    {
      key: "actions",
      label: "AKSI",
      render: (row) => (
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <Button variant="secondary" onClick={() => openInvoiceDetail(row.id)}>
            Detail
          </Button>
          <a
            className="download-link"
            href={`/api/internal/billing/invoices/${encodeURIComponent(row.id)}/pdf`}
            target="_blank"
            rel="noreferrer"
          >
            PDF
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
        description="Kelola pelanggan, katalog layanan Data Center, langganan, invoice multi-item, pembayaran manual, dan PDF privat."
        action={
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Button variant="secondary" icon="plus" onClick={() => setCreateCustomerOpen(true)}>
              Pelanggan
            </Button>
            <Button variant="secondary" icon="plus" onClick={() => setCreatePlanOpen(true)}>
              Paket Layanan
            </Button>
            <Button variant="secondary" icon="plus" onClick={() => setCreateSubOpen(true)}>
              Langganan
            </Button>
            <Button icon="plus" onClick={() => setCreateInvoiceOpen(true)}>
              Buat Invoice
            </Button>
          </div>
        }
      />

      {error && (
        <InlineNotice tone="error">
          {error} Pastikan BILLING_API_URL dan BILLING_INTERNAL_SECRET sudah dikonfigurasi di backend Express.
        </InlineNotice>
      )}

      {summary && (
        <section className="stat-grid">
          <StatCard
            label="Pelanggan Aktif"
            value={summary.active_customers ?? 0}
            note="Akun billing aktif"
            icon="users"
            tone="blue"
          />
          <StatCard
            label="Langganan Aktif"
            value={summary.active_subscriptions ?? 0}
            note="Layanan Data Center berjalan"
            icon="grid"
            tone="green"
          />
          <StatCard
            label="Total Piutang Aktif"
            value={formatMoney(summary.outstanding_idr ?? 0)}
            note={`${unpaidCount} invoice belum lunas`}
            icon="invoice"
            tone="amber"
          />
          <StatCard
            label="Total Terbayar"
            value={formatMoney(summary.total_paid_idr ?? 0)}
            note={`${summary.invoice_counts?.overdue ?? 0} invoice terlambat`}
            icon="check"
            tone="green"
          />
        </section>
      )}

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Button variant={tab === "invoices" ? "primary" : "secondary"} onClick={() => setTab("invoices")}>
              Invoice ({invoices.length})
            </Button>
            <Button variant={tab === "customers" ? "primary" : "secondary"} onClick={() => setTab("customers")}>
              Pelanggan ({customers.length})
            </Button>
            <Button variant={tab === "subscriptions" ? "primary" : "secondary"} onClick={() => setTab("subscriptions")}>
              Layanan Pelanggan ({subscriptions.length})
            </Button>
          </div>

          {tab === "invoices" && (
            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
              <select
                className="table-select"
                aria-label="Filter status invoice"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">Semua status</option>
                <option value="draft">Draft</option>
                <option value="issued">Terbit</option>
                <option value="partially_paid">Sebagian</option>
                <option value="paid">Lunas</option>
                <option value="overdue">Terlambat</option>
                <option value="void">Batal</option>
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
        ) : (
          <DataTable columns={subscriptionColumns} rows={subscriptions} empty="Belum ada layanan pelanggan." />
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
              options: [
                { value: "monthly", label: "Bulanan" },
                { value: "quarterly", label: "Triwulan" },
                { value: "annual", label: "Tahunan" },
                { value: "one_time", label: "Sekali Bayar" }
              ]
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

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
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
                <option value="issued">Terbit (Issued)</option>
                <option value="draft">Draft</option>
              </select>
            </label>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                <strong>Item Layanan</strong>
                <Button type="button" variant="secondary" onClick={addInvoiceItemRow}>
                  + Tambah Item
                </Button>
              </div>
              {invoiceForm.items.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1.4fr 1.6fr 0.7fr 1.1fr auto",
                    gap: "6px",
                    marginBottom: "8px",
                    alignItems: "center"
                  }}
                >
                  <select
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
                    placeholder="Deskripsi item"
                    value={item.description}
                    onChange={(e) => updateInvoiceItemRow(idx, { description: e.target.value })}
                  />
                  <input
                    type="number"
                    min="1"
                    required
                    value={item.quantity}
                    onChange={(e) => updateInvoiceItemRow(idx, { quantity: e.target.value })}
                  />
                  <input
                    type="number"
                    min="1"
                    required
                    placeholder="Harga IDR"
                    value={item.unit_price_idr}
                    onChange={(e) => updateInvoiceItemRow(idx, { unit_price_idr: e.target.value })}
                  />
                  <Button type="button" variant="secondary" onClick={() => removeInvoiceItemRow(idx)}>
                    ×
                  </Button>
                </div>
              ))}
            </div>

            <InlineNotice>
              Subtotal: <strong>{formatMoney(invoiceSubtotalPreview)}</strong> · Diskon:{" "}
              <strong>{formatMoney(invoiceDiscountPreview)}</strong> · PPN:{" "}
              <strong>{formatMoney(invoiceTaxPreview)}</strong> · Total:{" "}
              <strong>{formatMoney(invoiceTotalPreview)}</strong>
            </InlineNotice>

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
            <div style={{ display: "grid", gap: "12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <div>
                  <strong>{selectedInvoice.customer?.company_name}</strong>
                  <div className="cell-sub">{selectedInvoice.customer?.billing_email}</div>
                </div>
                <StatusBadge value={mapInvoiceStatusLabel(selectedInvoice.status)} />
              </div>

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

              <InlineNotice>
                Subtotal: <strong>{formatMoney(selectedInvoice.subtotal_idr || 0)}</strong> · Diskon:{" "}
                <strong>{formatMoney(selectedInvoice.discount_idr || 0)}</strong> · PPN:{" "}
                <strong>{formatMoney(selectedInvoice.tax_idr || 0)}</strong> · Total:{" "}
                <strong>{formatMoney(selectedInvoice.total_idr || 0)}</strong> · Sisa:{" "}
                <strong>
                  {formatMoney(Math.max(0, (selectedInvoice.total_idr || 0) - (selectedInvoice.paid_idr || 0)))}
                </strong>
              </InlineNotice>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <a
                  className="download-link"
                  href={`/api/internal/billing/invoices/${encodeURIComponent(selectedInvoice.id)}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Unduh PDF Privat
                </a>
                {selectedInvoice.status === "draft" && (
                  <Button variant="secondary" disabled={busyAction} onClick={() => handleStatusTransition("issued")}>
                    Terbitkan Invoice
                  </Button>
                )}
                {(selectedInvoice.status === "issued" || selectedInvoice.status === "partially_paid") && (
                  <Button variant="secondary" disabled={busyAction} onClick={() => handleStatusTransition("overdue")}>
                    Tandai Terlambat
                  </Button>
                )}
                {["draft", "issued", "overdue"].includes(selectedInvoice.status) &&
                  (selectedInvoice.paid_idr || 0) === 0 && (
                    <Button variant="secondary" disabled={busyAction} onClick={() => handleStatusTransition("void")}>
                      Batalkan (Void)
                    </Button>
                  )}
              </div>

              {Math.max(0, (selectedInvoice.total_idr || 0) - (selectedInvoice.paid_idr || 0)) > 0 &&
                !["void", "draft"].includes(selectedInvoice.status) && (
                <form className="modal-form" onSubmit={handleRecordPayment}>
                  <strong>Catat Pembayaran Manual</strong>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <label>
                      Nominal (IDR)
                      <input
                        type="number"
                        min="1"
                        max={Math.max(0, (selectedInvoice.total_idr || 0) - (selectedInvoice.paid_idr || 0))}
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
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    <label>
                      No. Referensi
                      <input
                        placeholder="TRX-..."
                        value={paymentRef}
                        onChange={(e) => setPaymentRef(e.target.value)}
                      />
                    </label>
                    <label>
                      Catatan
                      <input
                        placeholder="Opsional"
                        value={paymentNotes}
                        onChange={(e) => setPaymentNotes(e.target.value)}
                      />
                    </label>
                  </div>
                  <Button type="submit" disabled={busyAction}>
                    {busyAction ? "Memproses..." : "Catat Pembayaran"}
                  </Button>
                </form>
              )}

              {(selectedInvoice.payments || []).length > 0 && (
                <div>
                  <strong>Riwayat Pembayaran</strong>
                  <ul>
                    {selectedInvoice.payments.map((pay) => (
                      <li key={pay.id}>
                        {formatDate(pay.paid_at)} — {formatMoney(pay.amount_idr)} ({pay.payment_method}
                        {pay.reference_number ? ` · ${pay.reference_number}` : ""})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Modal>
      )}

      <Toast />
    </>
  );
}
