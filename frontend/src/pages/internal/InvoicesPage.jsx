import { useState } from "react";
import { api, formatDate, formatMoney } from "../../api.js";
import { Button, DataTable, FormModal, PageHeading, StatusBadge, TableSkeleton, useToast } from "../../components/ui/index.jsx";
import { useAuth } from "../../auth.jsx";
import { useResource } from "../../hooks.js";

export default function InvoicesPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useResource("/api/internal/invoices");
  const { data: users, error: customersError } = useResource("/api/internal/customers");
  const [createOpen, setCreateOpen] = useState(false);
  const { Toast, show } = useToast();
  const customers = (users || []).filter((entry) => entry.role === "client");
  const fields = [
    { name: "customerEmail", label: "Customer", type: "select", options: customers.map((customer) => ({ value: customer.email, label: `${customer.name} · ${customer.email}` })) },
    { name: "description", label: "Deskripsi layanan", placeholder: "Biaya colocation periode ..." },
    { name: "amount", label: "Jumlah (IDR)", type: "number", min: 1, step: 1, placeholder: "2500000" },
    { name: "dueDate", label: "Tanggal jatuh tempo", type: "date" }
  ];

  async function create(values) {
    const result = await api("/api/internal/invoices", { method: "POST", body: { ...values, amount: Number(values.amount) } });
    show(result.delivery.message);
    await reload();
  }

  async function updatePayment(invoice, status) {
    try {
      const result = await api(`/api/internal/invoices/${encodeURIComponent(invoice.id)}`, { method: "PATCH", body: { status } });
      show(result.notification?.message || `Status ${invoice.id} diperbarui menjadi ${status}.`);
      await reload();
    } catch (requestError) {
      show(requestError.message);
    }
  }

  const columns = [
    { key: "id", label: "NO. INVOICE" },
    { key: "customerName", label: "CUSTOMER", render: (row) => <div><strong>{row.customerName}</strong><small className="cell-sub">{row.customerEmail}</small></div> },
    { key: "description", label: "DESKRIPSI" },
    { key: "amount", label: "NILAI", render: (row) => formatMoney(row.amount) },
    { key: "dueDate", label: "JATUH TEMPO", render: (row) => formatDate(row.dueDate) },
    { key: "status", label: "STATUS", render: (row) => user.role === "admin" ? <select className="table-select" aria-label={`Status invoice ${row.id}`} value={row.status} onChange={(event) => updatePayment(row, event.target.value)}><option>Belum dibayar</option><option>Lunas</option></select> : <StatusBadge value={row.status} /> },
    { key: "pdf", label: "DOKUMEN", render: (row) => <a className="download-link" href={`/api/internal/invoices/${encodeURIComponent(row.id)}/pdf`} target="_blank" rel="noreferrer">Unduh PDF</a> }
  ];

  return <>
    <PageHeading eyebrow="INTERNAL / BILLING" title="Invoice & keuangan" description="Terbitkan tagihan layanan dan pantau status pembayaran pelanggan." action={user.role === "admin" ? <Button icon="plus" onClick={() => setCreateOpen(true)}>Terbitkan invoice</Button> : null} />
    {customersError && <div className="notice notice-error">{customersError}</div>}
    <section className="panel"><div className="table-toolbar"><div><h2>Invoice pelanggan</h2><p>PDF dibuat otomatis saat invoice diterbitkan.</p></div></div>{error ? <div className="notice notice-error">{error}</div> : loading ? <TableSkeleton rows={5} columns={columns.length} /> : <DataTable columns={columns} rows={data} empty="Belum ada invoice yang diterbitkan." />}</section>
    <Toast />
    {createOpen && <FormModal title="Terbitkan invoice" fields={fields} onClose={() => setCreateOpen(false)} onSubmit={create} />}
  </>;
}
