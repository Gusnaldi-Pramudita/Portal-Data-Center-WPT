import { api, formatDate } from "../../api.js";
import { DataTable, PageHeading, StatusBadge, TableSkeleton, useToast } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function TicketsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/tickets");
  const { data: admins, error: adminsError } = useResource("/api/internal/users");
  const wptAdmins = (admins || []).filter((entry) => entry.role === "admin");
  const { Toast, show } = useToast();

  async function update(ticket, updates) {
    try {
      const result = await api(`/api/internal/tickets/${encodeURIComponent(ticket.id)}`, { method: "PATCH", body: updates });
      if (result.report) show(result.report.message);
      else if (result.notification) show(result.notification.message);
      else show(`Status ${ticket.id} diperbarui.`);
      await reload();
    } catch (requestError) {
      show(requestError.message);
    }
  }

  const columns = [
    { key: "id", label: "REFERENSI", render: (row) => <div><strong>{row.id}</strong><small className="cell-sub">{row.client}</small></div> },
    { key: "title", label: "PERMINTAAN", render: (row) => <div><strong>{row.title}</strong><small className="cell-sub">{row.description}</small></div> },
    { key: "location", label: "LOKASI" },
    { key: "priority", label: "PRIORITAS" },
    { key: "assignee", label: "PIC WPT", render: (row) => row.status !== "Selesai" ? <select className="table-select" aria-label={`Tetapkan PIC WPT ${row.id}`} value={row.assignee} onChange={(event) => update(row, { assignee: event.target.value })}><option>Belum ditugaskan</option>{row.assignee !== "Belum ditugaskan" && !wptAdmins.some((admin) => admin.name === row.assignee) && <option disabled>{row.assignee} · historis</option>}{wptAdmins.map((admin) => <option key={admin.id}>{admin.name}</option>)}</select> : row.assignee },
    { key: "status", label: "STATUS", render: (row) => <StatusBadge value={row.status} /> },
    { key: "updatedAt", label: "DIPERBARUI", render: (row) => formatDate(row.updatedAt, true) },
    { key: "action", label: "TINDAKAN", render: (row) => row.status !== "Selesai" ? <select className="table-select" aria-label={`Ubah status ${row.id}`} value={row.status} onChange={(event) => update(row, { status: event.target.value })}><option>Menunggu</option><option>Dalam proses</option><option>Selesai</option></select> : "—" }
  ];

  return <>
    <PageHeading eyebrow="INTERNAL / SERVICE DESK" title="Smart Hands" description="Tinjau permintaan pelanggan, kelola penugasan, dan perbarui status layanan." />
    {error && <div className="notice notice-error">{error}</div>}
    {adminsError && <div className="notice notice-error">{adminsError}</div>}
    <section className="panel"><div className="table-toolbar"><div><h2>Semua permintaan layanan</h2><p>Penyelesaian layanan menyiapkan laporan PDF dan email.</p></div></div>{loading ? <TableSkeleton rows={5} columns={columns.length} /> : <DataTable columns={columns} rows={data} empty="Belum ada tiket Smart Hands." />}</section>
    <Toast />
  </>;
}
