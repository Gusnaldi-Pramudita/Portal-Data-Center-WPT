import { useMemo, useState } from "react";
import { api } from "../../api.js";
import {
  ConfirmDialog,
  DataTable,
  ErrorState,
  IncidentStatusBadge,
  PageHeading,
  SearchBox,
  StatCard,
  TableSkeleton,
  useToast
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { formatWibTimestamp } from "../../utils/operationalStatus.js";

export default function TicketsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/tickets");
  const { data: admins, error: adminsError } = useResource("/api/internal/users");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [pendingCompletion, setPendingCompletion] = useState(null);
  const [busy, setBusy] = useState(false);
  const { Toast, show } = useToast();

  const wptAdmins = (admins || []).filter((entry) => entry.role === "admin");
  const allTickets = data || [];
  const waitingCount = useMemo(() => allTickets.filter((t) => t.status === "Menunggu").length, [allTickets]);
  const inProgressCount = useMemo(() => allTickets.filter((t) => t.status === "Dalam proses").length, [allTickets]);
  const doneCount = useMemo(() => allTickets.filter((t) => t.status === "Selesai").length, [allTickets]);

  const filteredTickets = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allTickets.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (!term) return true;
      return `${t.id || ""} ${t.title || ""} ${t.client || ""} ${t.location || ""} ${t.assignee || ""}`
        .toLowerCase()
        .includes(term);
    });
  }, [allTickets, query, statusFilter, priorityFilter]);

  async function update(ticket, updates) {
    setBusy(true);
    try {
      const result = await api(`/api/internal/tickets/${encodeURIComponent(ticket.id)}`, {
        method: "PATCH",
        body: updates
      });
      if (result.report) show(result.report.message);
      else if (result.notification) show(result.notification.message);
      else show(`Status ${ticket.id} diperbarui.`);
      setPendingCompletion(null);
      await reload();
    } catch (requestError) {
      show(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  const columns = [
    {
      key: "id",
      label: "REFERENSI",
      render: (row) => (
        <div>
          <strong>{row.id}</strong>
          <small className="cell-sub">{row.client}</small>
        </div>
      )
    },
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
      key: "assignee",
      label: "PIC WPT",
      render: (row) =>
        row.status !== "Selesai" ? (
          <select
            className="table-select"
            aria-label={`Tetapkan PIC WPT ${row.id}`}
            value={row.assignee}
            onChange={(event) => update(row, { assignee: event.target.value })}
          >
            <option>Belum ditugaskan</option>
            {row.assignee !== "Belum ditugaskan" &&
              !wptAdmins.some((admin) => admin.name === row.assignee) && (
                <option disabled>{row.assignee} · historis</option>
              )}
            {wptAdmins.map((admin) => (
              <option key={admin.id}>{admin.name}</option>
            ))}
          </select>
        ) : (
          row.assignee
        )
    },
    {
      key: "status",
      label: "STATUS INSIDEN / LAYANAN",
      render: (row) => <IncidentStatusBadge status={row.status} />
    },
    {
      key: "updatedAt",
      label: "PEMBARUAN (WIB)",
      render: (row) => formatWibTimestamp(row.updatedAt)
    },
    {
      key: "action",
      label: "TINDAKAN",
      render: (row) =>
        row.status !== "Selesai" ? (
          <select
            className="table-select"
            aria-label={`Ubah status ${row.id}`}
            value={row.status}
            onChange={(event) => {
              const nextStatus = event.target.value;
              if (nextStatus === "Selesai") {
                setPendingCompletion(row);
              } else {
                update(row, { status: nextStatus });
              }
            }}
          >
            <option value="Menunggu">Menunggu</option>
            <option value="Dalam proses">Dalam proses</option>
            <option value="Selesai">Selesai</option>
          </select>
        ) : (
          "—"
        )
    }
  ];

  return (
    <>
      <PageHeading
        eyebrow="INTERNAL / SERVICE DESK"
        title="Smart Hands & Insiden Operasional"
        description="Tinjau permintaan pelanggan, kelola penugasan teknisi WPT, dan pantau penyelesaian layanan secara real-time."
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label="Total tiket" value={allTickets.length} note="Seluruh permintaan tercatat" icon="ticket" tone="blue" />
          <StatCard label="Menunggu" value={waitingCount} note="Belum ditangani" icon="alert" tone="amber" />
          <StatCard label="Dalam proses" value={inProgressCount} note="Sedang dikerjakan tim WPT" icon="activity" tone="blue" />
          <StatCard label="Selesai" value={doneCount} note="Laporan PDF tersedia" icon="check" tone="green" />
        </div>
      )}

      {adminsError && <ErrorState title="Gagal memuat daftar admin WPT" message={adminsError} />}

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>Semua permintaan layanan</h2>
            <p>
              Menampilkan {filteredTickets.length} dari {allTickets.length} tiket. Penyelesaian layanan menyiapkan laporan PDF dan email.
            </p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label="Filter status tiket"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">Semua status</option>
              <option value="Menunggu">Menunggu</option>
              <option value="Dalam proses">Dalam proses</option>
              <option value="Selesai">Selesai</option>
            </select>
            <select
              className="table-select"
              aria-label="Filter prioritas tiket"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
            >
              <option value="all">Semua prioritas</option>
              <option value="Normal">Normal</option>
              <option value="Tinggi">Tinggi</option>
              <option value="Kritis">Kritis</option>
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder="Cari tiket, lokasi, customer..." />
          </div>
        </div>
        {error ? (
          <ErrorState title="Gagal memuat daftar tiket Smart Hands" message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={5} columns={columns.length} />
        ) : (
          <DataTable columns={columns} rows={filteredTickets} empty="Belum ada tiket Smart Hands yang sesuai filter." />
        )}
      </section>

      <Toast />

      {pendingCompletion && (
        <ConfirmDialog
          title="Tandai tiket selesai?"
          message={`Menyelesaikan tiket ${pendingCompletion.id} (${pendingCompletion.title}) akan menerbitkan laporan PDF dan mengirim notifikasi ke pelanggan.`}
          confirmLabel="Ya, tandai selesai"
          onConfirm={() => update(pendingCompletion, { status: "Selesai" })}
          onClose={() => setPendingCompletion(null)}
          busy={busy}
        />
      )}
    </>
  );
}
