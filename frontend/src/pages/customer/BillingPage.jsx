import { formatDate, formatMoney } from "../../api.js";
import { DataTable, PageHeading, StatusBadge, TableSkeleton } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function BillingPage() {
  const { data, loading, error } = useResource("/api/customer/invoices");
  const columns = [
    { key: "id", label: "NO. INVOICE" },
    { key: "description", label: "DESKRIPSI" },
    { key: "issuedAt", label: "DITERBITKAN", render: (row) => formatDate(row.issuedAt) },
    { key: "dueDate", label: "JATUH TEMPO", render: (row) => formatDate(row.dueDate) },
    { key: "amount", label: "TOTAL", render: (row) => <strong>{formatMoney(row.amount)}</strong> },
    { key: "status", label: "STATUS", render: (row) => <StatusBadge value={row.status} /> },
    { key: "pdf", label: "DOKUMEN", render: (row) => <a className="download-link" href={`/api/customer/invoices/${encodeURIComponent(row.id)}/pdf`} target="_blank" rel="noreferrer">Unduh PDF ↓</a> }
  ];
  const totalOutstanding = (data || []).filter((invoice) => invoice.status !== "Lunas").reduce((total, invoice) => total + invoice.amount, 0);

  return <>
    <PageHeading eyebrow="CUSTOMER / BILLING" title="Invoice & tagihan" description="Tinjau rincian tagihan layanan Data Center dan unduh dokumen resmi." />
    <div className="billing-summary"><span className="billing-icon">Rp</span><div><small>Total tagihan terbuka</small><strong>{formatMoney(totalOutstanding)}</strong></div><span className="billing-count">{data?.filter((item) => item.status !== "Lunas").length || 0} tagihan</span></div>
    <section className="panel"><div className="table-toolbar"><div><h2>Riwayat invoice</h2><p>PDF tersedia untuk invoice yang diterbitkan.</p></div></div>{error ? <div className="notice notice-error">{error}</div> : loading ? <TableSkeleton rows={4} columns={columns.length} /> : <DataTable columns={columns} rows={data} empty="Belum ada invoice. Invoice layanan akan muncul di sini setelah diterbitkan WPT." />}</section>
  </>;
}
