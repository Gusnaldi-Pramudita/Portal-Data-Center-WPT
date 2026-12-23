import { useMemo, useState } from "react";
import { api } from "../../api.js";
import {
  Button,
  ConfirmDialog,
  DataTable,
  ErrorState,
  FormModal,
  IncidentStatusBadge,
  PageHeading,
  SearchBox,
  StatCard,
  TableSkeleton,
  useToast
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { formatWibTimestamp } from "../../utils/operationalStatus.js";

export default function ApprovalsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/approvals");
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [confirmDecision, setConfirmDecision] = useState(null);
  const [busy, setBusy] = useState(false);
  const { Toast, show } = useToast();

  const allApprovals = data || [];
  const waitingCount = useMemo(() => allApprovals.filter((a) => a.status === "Menunggu").length, [allApprovals]);
  const approvedCount = useMemo(() => allApprovals.filter((a) => a.status === "Disetujui").length, [allApprovals]);

  const filteredApprovals = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allApprovals.filter((a) => {
      if (statusFilter !== "all" && a.status !== statusFilter) return false;
      if (!term) return true;
      return `${a.id || ""} ${a.title || ""} ${a.type || ""} ${a.requester || ""} ${a.customerName || ""}`
        .toLowerCase()
        .includes(term);
    });
  }, [allApprovals, query, statusFilter]);

  async function confirmReview() {
    if (!confirmDecision || busy) return;
    setBusy(true);
    try {
      const { approval, status } = confirmDecision;
      const result = await api(`/api/internal/approvals/${encodeURIComponent(approval.id)}`, {
        method: "PATCH",
        body: { status }
      });
      show(result.report?.message || result.notification?.message || `Permintaan ${status.toLowerCase()}.`);
      setConfirmDecision(null);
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
          <small className="cell-sub">{row.type}</small>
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
    {
      key: "requester",
      label: "DIAJUKAN OLEH",
      render: (row) => (
        <div>
          <strong>{row.requester}</strong>
          {row.customerName && <small className="cell-sub">{row.customerName}</small>}
        </div>
      )
    },
    {
      key: "createdAt",
      label: "TANGGAL (WIB)",
      render: (row) => formatWibTimestamp(row.createdAt)
    },
    {
      key: "status",
      label: "STATUS",
      render: (row) => <IncidentStatusBadge status={row.status} />
    },
    {
      key: "review",
      label: "KEPUTUSAN",
      render: (row) =>
        row.status === "Menunggu" ? (
          <div className="button-row">
            <button
              type="button"
              className="button button-approve"
              onClick={() => setConfirmDecision({ approval: row, status: "Disetujui" })}
            >
              Setujui
            </button>
            <button
              type="button"
              className="button button-reject"
              onClick={() => setConfirmDecision({ approval: row, status: "Ditolak" })}
            >
              Tolak
            </button>
          </div>
        ) : (
          <div>
            <strong>{row.reviewer || "—"}</strong>
            {row.reviewedAt && <small className="cell-sub">{formatWibTimestamp(row.reviewedAt)}</small>}
          </div>
        )
    }
  ];

  const fields = [
    { name: "title", label: "Judul approval", placeholder: "Contoh: Akses maintenance di luar jam operasional" },
    {
      name: "type",
      label: "Kategori",
      type: "select",
      options: ["Operasional", "Akses Data Center", "Pergerakan aset", "Perubahan layanan"].map((value) => ({
        value,
        label: value
      }))
    },
    {
      name: "description",
      label: "Detail permintaan",
      type: "textarea",
      placeholder: "Jelaskan alasan, ruang lingkup, dan waktu pelaksanaan."
    }
  ];

  return (
    <>
      <PageHeading
        eyebrow="INTERNAL / CONTROL"
        title="Persetujuan operasional"
        description="Review permintaan operasional, akses maintenance, dan pergerakan barang sebelum dilaksanakan."
        action={
          <Button icon="plus" onClick={() => setCreateOpen(true)}>
            Ajukan approval
          </Button>
        }
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label="Total permintaan" value={allApprovals.length} note="Tercatat di sistem" icon="approval" tone="blue" />
          <StatCard label="Menunggu review" value={waitingCount} note="Memerlukan keputusan admin" icon="alert" tone="amber" />
          <StatCard label="Disetujui" value={approvedCount} note="Siap / telah dilaksanakan" icon="check" tone="green" />
        </div>
      )}

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>Daftar persetujuan</h2>
            <p>
              Menampilkan {filteredApprovals.length} dari {allApprovals.length} permintaan.
            </p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label="Filter status approval"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">Semua status</option>
              <option value="Menunggu">Menunggu</option>
              <option value="Disetujui">Disetujui</option>
              <option value="Ditolak">Ditolak</option>
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder="Cari judul, pemohon, kategori..." />
          </div>
        </div>
        {error ? (
          <ErrorState title="Gagal memuat daftar persetujuan" message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={4} columns={columns.length} />
        ) : (
          <DataTable columns={columns} rows={filteredApprovals} empty="Belum ada permintaan approval." />
        )}
      </section>

      <Toast />

      {createOpen && (
        <FormModal
          title="Ajukan approval"
          fields={fields}
          onClose={() => setCreateOpen(false)}
          onSubmit={async (values) => {
            await api("/api/internal/approvals", { method: "POST", body: values });
            show("Permintaan approval diajukan.");
            await reload();
          }}
        />
      )}

      {confirmDecision && (
        <ConfirmDialog
          title={`${confirmDecision.status === "Disetujui" ? "Setujui" : "Tolak"} permintaan ini?`}
          message={`Permintaan ${confirmDecision.approval.id} (${confirmDecision.approval.title}) akan ditandai ${confirmDecision.status}.`}
          confirmLabel={`Ya, ${confirmDecision.status === "Disetujui" ? "setujui" : "tolak"}`}
          onConfirm={confirmReview}
          onClose={() => setConfirmDecision(null)}
          busy={busy}
        />
      )}
    </>
  );
}
