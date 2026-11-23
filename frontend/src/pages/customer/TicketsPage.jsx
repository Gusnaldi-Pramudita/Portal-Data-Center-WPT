import { useState } from "react";
import { api, formatDate } from "../../api.js";
import { useAuth } from "../../auth.jsx";
import { Button, DataTable, FormModal, PageHeading, StatusBadge, TableSkeleton, useToast } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function CustomerTicketsPage() {
  const { user } = useAuth();
  const canView = user.permissions?.tickets === true;
  const canRequest = user.permissions?.requestSmartHands === true;
  const { data, loading, error, reload } = useResource("/api/customer/tickets", canView);
  const [createOpen, setCreateOpen] = useState(false);
  const { Toast, show } = useToast();
  const columns = [
    { key: "id", label: "REFERENSI" },
    { key: "title", label: "PERMINTAAN", render: (row) => <div><strong>{row.title}</strong><small className="cell-sub">{row.description}</small></div> },
    { key: "location", label: "LOKASI" },
    { key: "priority", label: "PRIORITAS" },
    { key: "status", label: "STATUS", render: (row) => <StatusBadge value={row.status} /> },
    { key: "assignee", label: "PIC WPT" },
    { key: "updatedAt", label: "DIPERBARUI", render: (row) => formatDate(row.updatedAt, true) }
  ];
  const fields = [
    { name: "title", label: "Judul layanan", placeholder: "Contoh: Pemeriksaan status server" },
    { name: "description", label: "Detail permintaan", type: "textarea", placeholder: "Jelaskan tindakan operasional yang Anda butuhkan." },
    { name: "location", label: "Lokasi / posisi rack", placeholder: "Contoh: A-03-U18" },
    { name: "priority", label: "Prioritas", type: "select", options: ["Normal", "Tinggi", "Kritis"].map((value) => ({ value, label: value })) }
  ];
  async function create(values) {
    const result = await api("/api/customer/tickets", { method: "POST", body: values });
    show(result.notification?.message
      ? `Permintaan Smart Hands tercatat. ${result.notification.message}`
      : "Permintaan Smart Hands berhasil dikirim ke tim WPT.");
    await reload();
  }

  return <>
    <PageHeading eyebrow="CUSTOMER / SERVICE DESK" title="Smart Hands" description="Ajukan dan pantau permintaan layanan operasional untuk server Anda." action={canRequest ? <Button icon="plus" onClick={() => setCreateOpen(true)}>Request layanan</Button> : null} />
    {canView && <section className="panel"><div className="table-toolbar"><div><h2>Riwayat permintaan</h2><p>Status terbaru setiap request yang Anda ajukan.</p></div></div>{error ? <div className="notice notice-error">{error}</div> : loading ? <TableSkeleton rows={4} columns={columns.length} /> : <DataTable columns={columns} rows={data || []} empty="Belum ada request Smart Hands." />}</section>}
    {!canView && canRequest && <div className="notice notice-info"><span className="audit-live-dot" /><span><strong>Izin khusus</strong><small>Akun Anda dapat membuat request Smart Hands, tetapi tidak dapat melihat riwayat tiket.</small></span></div>}
    <Toast />
    {createOpen && canRequest && <FormModal title="Request Smart Hands" fields={fields} submitLabel="Kirim permintaan" onClose={() => setCreateOpen(false)} onSubmit={create} />}
  </>;
}
