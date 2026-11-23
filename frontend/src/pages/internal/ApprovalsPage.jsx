import { useState } from "react";
import { api, formatDate } from "../../api.js";
import { Button, DataTable, FormModal, PageHeading, StatusBadge, TableSkeleton, useToast } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function ApprovalsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/approvals");
  const [createOpen, setCreateOpen] = useState(false);
  const { Toast, show } = useToast();

  async function review(approval, status) {
    try {
      const result = await api(`/api/internal/approvals/${encodeURIComponent(approval.id)}`, { method: "PATCH", body: { status } });
      show(result.report?.message || result.notification?.message || `Permintaan ${status.toLowerCase()}.`);
      await reload();
    } catch (requestError) {
      show(requestError.message);
    }
  }

  const columns = [
    { key: "id", label: "REFERENSI", render: (row) => <div><strong>{row.id}</strong><small className="cell-sub">{row.type}</small></div> },
    { key: "title", label: "PERMINTAAN", render: (row) => <div><strong>{row.title}</strong><small className="cell-sub">{row.description}</small></div> },
    { key: "requester", label: "DIAJUKAN OLEH", render: (row) => <div><strong>{row.requester}</strong>{row.customerName && <small className="cell-sub">{row.customerName}</small>}</div> },
    { key: "createdAt", label: "TANGGAL", render: (row) => formatDate(row.createdAt, true) },
    { key: "status", label: "STATUS", render: (row) => <StatusBadge value={row.status} /> },
    { key: "review", label: "KEPUTUSAN", render: (row) => row.status === "Menunggu" ? <div className="button-row"><button className="button button-approve" onClick={() => review(row, "Disetujui")}>Setujui</button><button className="button button-reject" onClick={() => review(row, "Ditolak")}>Tolak</button></div> : <div><strong>{row.reviewer || "—"}</strong>{row.reviewedAt && <small className="cell-sub">{formatDate(row.reviewedAt, true)}</small>}</div> }
  ];

  const fields = [
    { name: "title", label: "Judul approval", placeholder: "Contoh: Akses maintenance di luar jam operasional" },
    { name: "type", label: "Kategori", type: "select", options: ["Operasional", "Akses Data Center", "Pergerakan aset", "Perubahan layanan"].map((value) => ({ value, label: value })) },
    { name: "description", label: "Detail permintaan", type: "textarea", placeholder: "Jelaskan alasan, ruang lingkup, dan waktu pelaksanaan." }
  ];

  return <>
    <PageHeading eyebrow="INTERNAL / CONTROL" title="Persetujuan" description="Review permintaan operasional dan pergerakan barang sebelum dilaksanakan." action={<Button icon="plus" onClick={() => setCreateOpen(true)}>Ajukan approval</Button>} />
    <section className="panel"><div className="table-toolbar"><div><h2>Daftar persetujuan</h2><p>{data?.filter((item) => item.status === "Menunggu").length || 0} permintaan membutuhkan review.</p></div></div>{error ? <div className="notice notice-error">{error}</div> : loading ? <TableSkeleton rows={4} columns={columns.length} /> : <DataTable columns={columns} rows={data} empty="Belum ada permintaan approval." />}</section>
    <Toast />
    {createOpen && <FormModal title="Ajukan approval" fields={fields} onClose={() => setCreateOpen(false)} onSubmit={async (values) => { await api("/api/internal/approvals", { method: "POST", body: values }); show("Permintaan approval diajukan."); await reload(); }} />}
  </>;
}
