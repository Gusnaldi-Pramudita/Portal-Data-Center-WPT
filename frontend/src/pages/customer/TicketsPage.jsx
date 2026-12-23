import { useMemo, useState } from "react";
import { api } from "../../api.js";
import { useAuth } from "../../auth.jsx";
import {
  Button,
  DataTable,
  ErrorState,
  FormModal,
  IncidentStatusBadge,
  InlineNotice,
  PageHeading,
  SearchBox,
  StatCard,
  TableSkeleton,
  useToast
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { formatWibTimestamp } from "../../utils/operationalStatus.js";

export default function CustomerTicketsPage() {
  const { user } = useAuth();
  const canView = user.permissions?.tickets === true;
  const canRequest = user.permissions?.requestSmartHands === true;
  const { data, loading, error, reload } = useResource("/api/customer/tickets", canView);
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const { Toast, show } = useToast();

  const allTickets = data || [];
  const activeCount = useMemo(() => allTickets.filter((t) => t.status !== "Selesai").length, [allTickets]);

  const filteredTickets = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allTickets.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (!term) return true;
      return `${t.id || ""} ${t.title || ""} ${t.location || ""} ${t.assignee || ""}`.toLowerCase().includes(term);
    });
  }, [allTickets, query, statusFilter]);

  const columns = [
    { key: "id", label: "REFERENSI" },
    {
      key: "title",
      label: "PERMINTAAN",
      render: (row) => (
        <div>
          <strong>{row.title}</strong>
          <small className="cell-sub">{row.description}</small>
        </div>
      )
    },
    { key: "location", label: "LOKASI" },
    { key: "priority", label: "PRIORITAS" },
    {
      key: "status",
      label: "STATUS",
      render: (row) => <IncidentStatusBadge status={row.status} />
    },
    { key: "assignee", label: "PIC WPT" },
    { key: "updatedAt", label: "DIPERBARUI (WIB)", render: (row) => formatWibTimestamp(row.updatedAt) }
  ];

  const fields = [
    { name: "title", label: "Judul layanan", placeholder: "Contoh: Pemeriksaan status server" },
    {
      name: "description",
      label: "Detail permintaan",
      type: "textarea",
      placeholder: "Jelaskan tindakan operasional yang Anda butuhkan."
    },
    { name: "location", label: "Lokasi / posisi rack", placeholder: "Contoh: A-03-U18" },
    {
      name: "priority",
      label: "Prioritas",
      type: "select",
      options: ["Normal", "Tinggi", "Kritis"].map((value) => ({ value, label: value }))
    }
  ];

  async function create(values) {
    const result = await api("/api/customer/tickets", { method: "POST", body: values });
    show(
      result.notification?.message
        ? `Permintaan Smart Hands tercatat. ${result.notification.message}`
        : "Permintaan Smart Hands berhasil dikirim ke tim WPT."
    );
    await reload();
  }

  return (
    <>
      <PageHeading
        eyebrow="CUSTOMER / SERVICE DESK"
        title="Smart Hands"
        description="Ajukan dan pantau permintaan layanan operasional untuk server perusahaan Anda."
        action={
          canRequest ? (
            <Button icon="plus" onClick={() => setCreateOpen(true)}>
              Request layanan
            </Button>
          ) : null
        }
      />

      {canView && !loading && !error && (
        <div className="stats-grid">
          <StatCard label="Total request" value={allTickets.length} note="Riwayat permintaan perusahaan" icon="ticket" tone="blue" />
          <StatCard label="Sedang aktif" value={activeCount} note="Menunggu / dalam penanganan WPT" icon="activity" tone="amber" />
        </div>
      )}

      {canView && (
        <section className="panel">
          <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
            <div>
              <h2>Riwayat permintaan</h2>
              <p>
                Menampilkan {filteredTickets.length} dari {allTickets.length} request yang diajukan.
              </p>
            </div>
            <div className="toolbar-controls">
              <select
                className="table-select"
                aria-label="Filter status permintaan"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">Semua status</option>
                <option value="Menunggu">Menunggu</option>
                <option value="Dalam proses">Dalam proses</option>
                <option value="Selesai">Selesai</option>
              </select>
              <SearchBox value={query} onChange={setQuery} placeholder="Cari tiket atau lokasi..." />
            </div>
          </div>
          {error ? (
            <ErrorState title="Gagal memuat riwayat Smart Hands" message={error} onRetry={reload} />
          ) : loading ? (
            <TableSkeleton rows={4} columns={columns.length} />
          ) : (
            <DataTable columns={columns} rows={filteredTickets} empty="Belum ada request Smart Hands." />
          )}
        </section>
      )}

      {!canView && canRequest && (
        <InlineNotice>
          Izin khusus: akun Anda dapat membuat request Smart Hands, tetapi tidak memiliki izin melihat riwayat tiket.
        </InlineNotice>
      )}

      <Toast />
      {createOpen && canRequest && (
        <FormModal
          title="Request Smart Hands"
          fields={fields}
          submitLabel="Kirim permintaan"
          onClose={() => setCreateOpen(false)}
          onSubmit={create}
        />
      )}
    </>
  );
}
