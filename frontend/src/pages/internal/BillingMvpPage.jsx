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
import { useT } from "../../i18n.jsx";

export default function BillingMvpPage() {
  const { t } = useT();
  const { Toast, show } = useToast();

  const INVOICE_STATUS_LABELS = {
    draft: t("b.draft"),
    issued: t("b.issued"),
    partially_paid: t("b.partiallyPaid"),
    paid: t("b.paid"),
    overdue: t("b.overdue"),
    void: t("b.void")
  };

  const CATEGORY_LABELS = {
    colocation: t("b.categoryColocation"),
    dedicated_server: t("b.categoryDedicated"),
    cloud_vps: t("b.categoryVps"),
    bandwidth: t("b.categoryBandwidth"),
    addon: t("b.categoryAddon")
  };

  const CYCLE_LABELS = {
    monthly: t("b.cycleMonthly"),
    quarterly: t("b.cycleQuarterly"),
    annual: t("b.cycleAnnual"),
    one_time: t("b.cycleOneTime")
  };

  const PAYMENT_METHODS = [
    { value: "bank_transfer", label: t("b.methodBank") },
    { value: "virtual_account", label: t("b.methodVirtual") },
    { value: "manual", label: t("b.methodManual") }
  ];

  function paymentMethodLabel(value) {
    return PAYMENT_METHODS.find((method) => method.value === value)?.label || value;
  }

  function mapInvoiceStatusLabel(status) {
    return INVOICE_STATUS_LABELS[status] || status;
  }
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
    show(t("b.customerAdded"));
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
    show(t("b.planAdded"));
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
    show(t("b.subscriptionAdded"));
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
      show(t("b.invoiceCreated", { number: res?.data?.invoice_number || "" }));
      setCreateInvoiceOpen(false);
      await loadAll();
    } catch (err) {
      show(err.message || t("b.createInvoiceError"));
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
      show(err.message || t("b.loadDetailError"));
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
      show(t("b.paymentRecorded"));
      await loadAll();
    } catch (err) {
      show(err.message || t("b.paymentError"));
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
      show(t("b.statusUpdated", { status: mapInvoiceStatusLabel(nextStatus) }));
      await loadAll();
    } catch (err) {
      show(err.message || t("b.statusError"));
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
      label: t("b.customerCompany"),
      render: (row) => (
        <div>
          <strong>{row.company_name}</strong>
          <small className="cell-sub">{row.billing_name}</small>
        </div>
      )
    },
    { key: "billing_email", label: t("b.customerEmail") },
    { key: "tax_id_npwp", label: t("b.customerNpwp"), render: (row) => row.tax_id_npwp || "—" },
    {
      key: "status",
      label: t("b.customerStatus"),
      render: (row) => <StatusBadge value={row.status === "active" ? t("b.active") : row.status} />
    }
  ];

  const planColumns = [
    { key: "code", label: t("b.planCode") },
    {
      key: "name",
      label: t("b.planName"),
      render: (row) => (
        <div>
          <strong>{row.name}</strong>
          {row.description && <small className="cell-sub">{row.description}</small>}
        </div>
      )
    },
    {
      key: "category",
      label: t("b.planCategory"),
      render: (row) => CATEGORY_LABELS[row.category] || row.category
    },
    {
      key: "billing_cycle",
      label: t("b.planCycle"),
      render: (row) => CYCLE_LABELS[row.billing_cycle] || row.billing_cycle
    },
    {
      key: "base_price_idr",
      label: t("b.planPrice"),
      render: (row) => (
        <span>
          <strong>{formatMoney(row.base_price_idr)}</strong>
          <small className="cell-sub">{t("b.perUnit", { unit: row.unit_label || "unit" })}</small>
        </span>
      )
    },
    {
      key: "is_active",
      label: t("b.planStatus"),
      render: (row) => <StatusBadge value={row.is_active ? t("b.active") : t("b.cancelled")} />
    }
  ];

  const subscriptionColumns = [
    {
      key: "customer",
      label: t("b.subscriptionCustomer"),
      render: (row) => row.customer?.company_name || `#${row.customer_id}`
    },
    { key: "description", label: t("b.subscriptionService") },
    {
      key: "service_plan",
      label: t("b.subscriptionPlan"),
      render: (row) =>
        row.service_plan
          ? `${row.service_plan.name} (${CATEGORY_LABELS[row.service_plan.category] || row.service_plan.category})`
          : "—"
    },
    { key: "quantity", label: t("b.subscriptionQty") },
    {
      key: "unit_price_idr",
      label: t("b.subscriptionPrice"),
      render: (row) => formatMoney(row.unit_price_idr)
    },
    {
      key: "next_billing_date",
      label: t("b.subscriptionNext"),
      render: (row) => formatDate(row.next_billing_date)
    },
    {
      key: "status",
      label: t("b.subscriptionStatus"),
      render: (row) => <StatusBadge value={row.status === "active" ? t("b.active") : row.status} />
    }
  ];

  const invoiceColumns = [
    { key: "invoice_number", label: t("b.invoiceNumber") },
    {
      key: "customer",
      label: t("b.invoiceCustomer"),
      render: (row) => (
        <div>
          <strong>{row.customer?.company_name || "—"}</strong>
          <small className="cell-sub">{row.customer?.billing_email || ""}</small>
        </div>
      )
    },
    { key: "issued_at", label: t("b.invoiceIssued"), render: (row) => formatDate(row.issued_at || row.created_at) },
    { key: "due_date", label: t("b.invoiceDue"), render: (row) => formatDate(row.due_date) },
    { key: "total_idr", label: t("b.invoiceTotal"), render: (row) => <strong>{formatMoney(row.total_idr)}</strong> },
    {
      key: "balance_due_idr",
      label: t("b.invoiceBalance"),
      render: (row) => formatMoney(Math.max(0, Number(row.total_idr || 0) - Number(row.paid_idr || 0)))
    },
    {
      key: "status",
      label: t("b.invoiceStatus"),
      render: (row) => <StatusBadge value={mapInvoiceStatusLabel(row.status)} />
    },
    {
      key: "actions",
      label: t("b.invoiceActions"),
      render: (row) => (
        <div className="button-row">
          <Button variant="secondary" onClick={() => openInvoiceDetail(row.id)}>
            {t("b.detail")}
          </Button>
          <a
            className="download-link"
            href={`/api/internal/billing/invoices/${encodeURIComponent(row.id)}/pdf`}
            target="_blank"
            rel="noreferrer"
          >
            {t("b.pdf")} ↓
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
        title={t("b.title")}
        description={t("b.description")}
        action={
          <div className="dashboard-quick-actions">
            <Button variant="secondary" icon="plus" onClick={() => setCreateCustomerOpen(true)} disabled={Boolean(error)}>
              {t("b.newCustomer")}
            </Button>
            <Button variant="secondary" icon="plus" onClick={() => setCreatePlanOpen(true)} disabled={Boolean(error)}>
              {t("b.newPlan")}
            </Button>
            <Button variant="secondary" icon="plus" onClick={() => setCreateSubOpen(true)} disabled={Boolean(error)}>
              {t("b.newSubscription")}
            </Button>
            <Button icon="plus" onClick={() => setCreateInvoiceOpen(true)} disabled={Boolean(error)}>
              {t("b.newInvoice")}
            </Button>
          </div>
        }
      />

      {error && (
        <ErrorState
          title={t("b.errorTitle")}
          message={t("b.errorMessage", { error })}
          onRetry={loadAll}
        />
      )}

      {summary && (
        <>
          <section className="stats-grid">
            <StatCard
              label={t("b.activeCustomers")}
              value={summary.active_customers ?? 0}
              note={t("b.activeCustomersNote")}
              icon="users"
              tone="blue"
            />
            <StatCard
              label={t("b.activeSubscriptions")}
              value={summary.active_subscriptions ?? 0}
              note={t("b.activeSubscriptionsNote")}
              icon="grid"
              tone="green"
            />
            <StatCard
              label={t("b.outstanding")}
              value={formatMoney(summary.outstanding_idr ?? 0)}
              note={t("b.outstandingNote", { count: unpaidCount })}
              icon="invoice"
              tone="amber"
            />
            <StatCard
              label={t("b.paidTotal")}
              value={formatMoney(summary.total_paid_idr ?? 0)}
              note={t("b.paidNote", { count: summary.invoice_counts?.overdue ?? 0 })}
              icon="check"
              tone="green"
            />
          </section>

          <section className="billing-distribution-bar" aria-label={t("b.distributionAria")}>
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
          <div className="filter-buttons" role="tablist" aria-label={t("b.billingModules")}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "invoices"}
              className={tab === "invoices" ? "filter-active" : ""}
              onClick={() => setTab("invoices")}
            >
              {t("b.tabInvoices", { count: invoices.length })}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "customers"}
              className={tab === "customers" ? "filter-active" : ""}
              onClick={() => setTab("customers")}
            >
              {t("b.tabCustomers", { count: customers.length })}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "subscriptions"}
              className={tab === "subscriptions" ? "filter-active" : ""}
              onClick={() => setTab("subscriptions")}
            >
              {t("b.tabSubscriptions", { count: subscriptions.length })}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "plans"}
              className={tab === "plans" ? "filter-active" : ""}
              onClick={() => setTab("plans")}
            >
              {t("b.tabPlans", { count: plans.length })}
            </button>
          </div>

          {tab === "invoices" && (
            <div className="toolbar-controls">
              <select
                className="table-select"
                aria-label={t("b.invoiceFilterAria")}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">{t("b.allStatus")}</option>
                {Object.entries(INVOICE_STATUS_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                className="table-select"
                aria-label={t("b.sortAria")}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                <option value="latest">{t("b.latest")}</option>
                <option value="due_asc">{t("b.dueAsc")}</option>
                <option value="amount_desc">{t("b.amountDesc")}</option>
              </select>
              <SearchBox value={invoiceSearch} onChange={setInvoiceSearch} placeholder={t("b.searchInvoice")} />
            </div>
          )}

          {tab === "customers" && (
            <SearchBox value={customerSearch} onChange={setCustomerSearch} placeholder={t("b.searchCustomer")} />
          )}
        </div>

        {loading ? (
          <TableSkeleton rows={5} columns={5} />
        ) : tab === "invoices" ? (
          <DataTable columns={invoiceColumns} rows={filteredInvoices} empty={t("b.emptyInvoices")} />
        ) : tab === "customers" ? (
          <DataTable columns={customerColumns} rows={filteredCustomers} empty={t("b.emptyCustomers")} />
        ) : tab === "subscriptions" ? (
          <DataTable columns={subscriptionColumns} rows={subscriptions} empty={t("b.emptySubscriptions")} />
        ) : (
          <DataTable columns={planColumns} rows={plans} empty={t("b.emptyPlans")} />
        )}
      </section>

      {createCustomerOpen && (
        <FormModal
          title={t("b.customerTitle")}
          onClose={() => setCreateCustomerOpen(false)}
          onSubmit={handleCreateCustomer}
          fields={[
            { name: "company_name", label: t("b.customerCompany"), placeholder: t("b.customerCompanyPlaceholder") },
            { name: "billing_name", label: t("b.customerBillingName"), placeholder: t("b.customerBillingNamePlaceholder") },
            { name: "billing_email", label: t("b.customerEmail"), type: "email", placeholder: t("b.customerEmailPlaceholder") },
            { name: "tax_id_npwp", label: t("b.customerNpwpOptional"), required: false },
            { name: "address", label: t("b.customerAddressOptional"), type: "textarea", required: false }
          ]}
        />
      )}

      {createPlanOpen && (
        <FormModal
          title={t("b.planTitle")}
          onClose={() => setCreatePlanOpen(false)}
          onSubmit={handleCreatePlan}
          fields={[
            { name: "code", label: t("b.planCode"), placeholder: t("b.planCodePlaceholder") },
            { name: "name", label: t("b.planName"), placeholder: t("b.planNamePlaceholder") },
            {
              name: "category",
              label: t("b.planCategory"),
              type: "select",
              options: Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))
            },
            { name: "unit_label", label: t("b.planUnit"), placeholder: t("b.planUnitPlaceholder"), value: t("b.unitDefault") },
            {
              name: "billing_cycle",
              label: t("b.planCycle"),
              type: "select",
              options: Object.entries(CYCLE_LABELS).map(([value, label]) => ({ value, label }))
            },
            { name: "base_price_idr", label: t("b.planBasePrice"), type: "number", min: 1, step: 1 },
            { name: "description", label: t("b.planDescriptionOptional"), type: "textarea", required: false }
          ]}
        />
      )}

      {createSubOpen && (
        <FormModal
          title={t("b.subscriptionTitle")}
          onClose={() => setCreateSubOpen(false)}
          onSubmit={handleCreateSubscription}
          fields={[
            {
              name: "customer_id",
              label: t("b.subscriptionCustomer"),
              type: "select",
              options: customers.map((c) => ({ value: c.id, label: c.company_name }))
            },
            {
              name: "service_plan_id",
              label: t("b.subscriptionPlan"),
              type: "select",
              options: plans.map((p) => ({
                value: p.id,
                label: `${p.name} (${formatMoney(p.base_price_idr)})`
              }))
            },
            { name: "description", label: t("b.subscriptionLabel"), placeholder: t("b.subscriptionLabelPlaceholder"), required: false },
            { name: "quantity", label: t("b.subscriptionQty"), type: "number", min: 1, step: 1, value: "1" },
            { name: "unit_price_idr", label: t("b.subscriptionPriceOptional"), type: "number", min: 1, required: false },
            { name: "billing_day", label: t("b.subscriptionBillingDay"), type: "number", min: 1, max: 28, value: "1" },
            {
              name: "next_billing_date",
              label: t("b.subscriptionNext"),
              type: "date",
              value: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
            }
          ]}
        />
      )}

      {createInvoiceOpen && (
        <Modal title={t("b.invoiceCreateTitle")} onClose={() => setCreateInvoiceOpen(false)}>
          <form className="modal-form" onSubmit={handleCreateInvoice}>
            <label>
              {t("b.invoiceCustomer")}
              <select
                required
                value={invoiceForm.customer_id}
                onChange={(e) => setInvoiceForm((p) => ({ ...p, customer_id: e.target.value }))}
              >
                <option value="">{t("b.invoiceSelectCustomer")}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.company_name}
                  </option>
                ))}
              </select>
            </label>

            <div className="form-grid-3">
              <label>
                {t("b.invoiceDue")}
                <input
                  type="date"
                  required
                  value={invoiceForm.due_date}
                  onChange={(e) => setInvoiceForm((p) => ({ ...p, due_date: e.target.value }))}
                />
              </label>
              <label>
                {t("b.invoiceDiscount")}
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={invoiceForm.discount_idr}
                  onChange={(e) => setInvoiceForm((p) => ({ ...p, discount_idr: e.target.value }))}
                />
              </label>
              <label>
                {t("b.invoicePpn")}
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
              {t("b.invoiceStatus")}
              <select
                value={invoiceForm.status}
                onChange={(e) => setInvoiceForm((p) => ({ ...p, status: e.target.value }))}
              >
                <option value="issued">{t("b.issued")}</option>
                <option value="draft">{t("b.draft")}</option>
              </select>
            </label>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                <strong>{t("b.invoiceItems")}</strong>
                <Button type="button" variant="secondary" onClick={addInvoiceItemRow}>
                  {t("b.addItem")}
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
                <span>{t("b.subtotal")}</span>
                <strong>{formatMoney(invoiceSubtotalPreview)}</strong>
              </div>
              <div>
                <span>{t("b.discount")}</span>
                <strong>- {formatMoney(invoiceDiscountPreview)}</strong>
              </div>
              <div>
                <span>{t("b.tax", { percent: invoiceForm.tax_rate_percent || 0 })}</span>
                <strong>{formatMoney(invoiceTaxPreview)}</strong>
              </div>
              <div className="financial-total-row">
                <span>{t("b.estimatedTotal")}</span>
                <strong>{formatMoney(invoiceTotalPreview)}</strong>
              </div>
            </div>

            <div className="modal-actions">
              <Button type="button" variant="secondary" onClick={() => setCreateInvoiceOpen(false)}>
                {t("b.cancel")}
              </Button>
              <Button type="submit" disabled={busyAction}>
                {busyAction ? t("b.saving") : t("b.saveInvoice")}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {selectedInvoice && (
        <Modal
          title={`${t("b.detailTitle")} ${selectedInvoice.invoice_number || ""}`}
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
                  <dt>{t("b.detailIssued")}</dt>
                  <dd>{formatDate(selectedInvoice.issued_at || selectedInvoice.created_at)}</dd>
                </div>
                <div>
                  <dt>{t("b.detailDue")}</dt>
                  <dd>{formatDate(selectedInvoice.due_date)}</dd>
                </div>
              </dl>

              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t("b.itemDescription")}</th>
                      <th>{t("b.itemQty")}</th>
                      <th>{t("b.itemPrice")}</th>
                      <th>{t("b.itemTotal")}</th>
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
                                <span>{t("b.subtotal")}</span>
                                <strong>{formatMoney(selectedInvoice.subtotal_idr || 0)}</strong>
                              </div>
                              <div>
                                <span>{t("b.discount")}</span>
                                <strong>- {formatMoney(selectedInvoice.discount_idr || 0)}</strong>
                              </div>
                              <div>
                                <span>{t("b.taxShort")}</span>
                                <strong>{formatMoney(selectedInvoice.tax_idr || 0)}</strong>
                              </div>
                              <div>
                                <span>{t("b.paid")}</span>
                                <strong>{formatMoney(selectedInvoice.paid_idr || 0)}</strong>
                              </div>
                              <div className="financial-total-row">
                                <span>{t("b.balance")}</span>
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
                  {t("b.downloadPdf")} ↓
                </a>
                {selectedInvoice.status === "draft" && (
                  <Button variant="primary" disabled={busyAction} onClick={() => handleStatusTransition("issued")}>
                    {t("b.issueInvoice")}
                  </Button>
                )}
                {(selectedInvoice.status === "issued" || selectedInvoice.status === "partially_paid") && (
                  <Button variant="secondary" disabled={busyAction} onClick={() => handleStatusTransition("overdue")}>
                    {t("b.markOverdue")}
                  </Button>
                )}
                {["draft", "issued", "overdue"].includes(selectedInvoice.status) &&
                  (selectedInvoice.paid_idr || 0) === 0 && (
                    <Button variant="reject" disabled={busyAction} onClick={() => setConfirmVoidOpen(true)}>
                      {t("b.voidInvoice")}
                    </Button>
                  )}
              </div>

              {Math.max(0, Number(selectedInvoice.total_idr || 0) - Number(selectedInvoice.paid_idr || 0)) > 0 &&
                !["void", "draft"].includes(selectedInvoice.status) && (
                  <form className="modal-form" onSubmit={requestPaymentSubmit}>
                    <strong>{t("b.recordPayment")}</strong>
                    <div className="form-grid-2">
                      <label>
                        {t("b.paymentAmount")}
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
                        {t("b.paymentMethod")}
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
                        {t("b.paymentReference")}
                        <input placeholder={t("b.paymentReferencePlaceholder")} value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} />
                      </label>
                      <label>
                        {t("b.paymentNotes")}
                        <input placeholder={t("b.paymentNotesPlaceholder")} value={paymentNotes} onChange={(e) => setPaymentNotes(e.target.value)} />
                      </label>
                    </div>
                    <Button type="submit" disabled={busyAction}>
                      {busyAction ? t("b.processing") : t("b.recordPayment")}
                    </Button>
                  </form>
                )}

              {(selectedInvoice.payments || []).length > 0 && (
                <div>
                  <strong style={{ display: "block", marginBottom: "8px", color: "var(--color-ink)" }}>
                    {t("b.paymentHistory")}
                  </strong>
                  <div className="stack-list" style={{ padding: 0 }}>
                    {selectedInvoice.payments.map((pay) => (
                      <div className="list-row" key={pay.id}>
                        <span className="list-indicator" />
                        <div className="list-row-copy">
                          <strong>{formatMoney(pay.amount_idr)}</strong>
                          <small>
                            {formatDate(pay.paid_at)} · {paymentMethodLabel(pay.payment_method)}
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
          title={t("b.voidTitle")}
          message={t("b.voidMessage", {
            number: selectedInvoice.invoice_number
          })}
          confirmLabel={t("b.voidConfirm")}
          onConfirm={() => handleStatusTransition("void")}
          onClose={() => setConfirmVoidOpen(false)}
          busy={busyAction}
        />
      )}

      {confirmPaymentOpen && selectedInvoice && (
        <ConfirmDialog
          title={t("b.paymentConfirmTitle")}
          message={t("b.paymentConfirmMessage", {
            amount: formatMoney(Number(paymentAmount || 0)),
            number: selectedInvoice.invoice_number
          })}
          confirmLabel={t("b.paymentConfirm")}
          onConfirm={confirmRecordPayment}
          onClose={() => setConfirmPaymentOpen(false)}
          busy={busyAction}
        />
      )}

      <Toast />
    </>
  );
}
