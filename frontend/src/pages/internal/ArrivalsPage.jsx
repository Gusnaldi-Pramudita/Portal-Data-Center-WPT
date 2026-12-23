import { useMemo, useState } from "react";
import { api } from "../../api.js";
import {
  Button,
  DataTable,
  ErrorState,
  IncidentStatusBadge,
  Modal,
  PageHeading,
  SearchBox,
  StatCard,
  TableSkeleton,
  useToast
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { formatWibTimestamp } from "../../utils/operationalStatus.js";

export default function ArrivalsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/arrivals");
  const [reviewTarget, setReviewTarget] = useState(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const { Toast, show } = useToast();

  const allArrivals = data || [];
  const waitingCount = useMemo(() => allArrivals.filter((a) => a.status === "Menunggu").length, [allArrivals]);
  const approvedCount = useMemo(() => allArrivals.filter((a) => a.status === "Disetujui").length, [allArrivals]);

  const filteredArrivals = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allArrivals.filter((a) => {
      if (statusFilter !== "all" && a.status !== statusFilter) return false;
      if (!term) return true;
      return `${a.id || ""} ${a.visitorName || ""} ${a.customerName || ""} ${a.location || ""} ${a.purpose || ""}`
        .toLowerCase()
        .includes(term);
    });
  }, [allArrivals, query, statusFilter]);

  async function review(reviewNote) {
    const { arrival, status } = reviewTarget;
    const result = await api(`/api/internal/arrivals/${encodeURIComponent(arrival.id)}`, {
      method: "PATCH",
      body: { status, reviewNote }
    });
    setReviewTarget(null);
    show(result.notification?.message || `Permintaan kedatangan ${status.toLowerCase()}.`);
    await reload();
  }

  const columns = [
    {
      key: "id",
      label: "REFERENSI",
      render: (row) => (
        <div>
          <strong>{row.id}</strong>
          <small className="cell-sub">{row.customerName}</small>
        </div>
      )
    },
    {
      key: "visitorName",
      label: "PENGUNJUNG",
      render: (row) => (
        <div>
          <strong>{row.visitorName}</strong>
          <small className="cell-sub">{row.visitorCompany}</small>
          <small className="cell-sub">
            {row.visitorEmail} · {row.visitorPhone}
          </small>
          {row.companionNames?.length > 0 && (
            <small className="cell-sub">Pengunjung lain: {row.companionNames.join(", ")}</small>
          )}
          <small className="cell-sub">Diminta oleh {row.requesterName}</small>
        </div>
      )
    },
    {
      key: "visitAt",
      label: "JADWAL (WIB)",
      render: (row) => (
        <div>
          {formatWibTimestamp(row.visitAt)}
          <small className="cell-sub">
            {row.durationHours} jam · {row.visitorCount} orang
          </small>
        </div>
      )
    },
    {
      key: "purpose",
      label: "TUJUAN & LOKASI",
      render: (row) => (
        <div>
          <strong>{row.purpose}</strong>
          <small className="cell-sub">{row.location}</small>
          <small className="cell-sub">
            {row.equipment || "Tanpa alat khusus"}
            {row.notes ? ` · ${row.notes}` : ""}
          </small>
        </div>
      )
    },
    {
      key: "status",
      label: "STATUS",
      render: (row) => (
        <div>
          <IncidentStatusBadge status={row.status} />
          {row.reviewNote && <small className="cell-sub">{row.reviewNote}</small>}
          {row.reviewer && <small className="cell-sub">Review: {row.reviewer}</small>}
        </div>
      )
    },
    {
      key: "actions",
      label: "TINDAKAN",
      render: (row) =>
        row.status === "Menunggu" ? (
          <div className="button-row">
            <button
              type="button"
              className="button button-approve"
              onClick={() => setReviewTarget({ arrival: row, status: "Disetujui" })}
            >
              Setujui
            </button>
            <button
              type="button"
              className="button button-reject"
              onClick={() => setReviewTarget({ arrival: row, status: "Ditolak" })}
            >
              Tolak
            </button>
          </div>
        ) : row.status === "Disetujui" ? (
          <Button variant="secondary" onClick={() => setReviewTarget({ arrival: row, status: "Selesai" })}>
            Tandai selesai
          </Button>
        ) : (
          "—"
        )
    }
  ];

  return (
    <>
      <PageHeading
        eyebrow="INTERNAL / ACCESS CONTROL"
        title="Kedatangan Data Center"
        description="Tinjau jadwal kunjungan customer, kebutuhan akses fisik, dan status persetujuan."
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label="Total kunjungan" value={allArrivals.length} note="Permintaan kunjungan tercatat" icon="users" tone="blue" />
          <StatCard label="Menunggu review" value={waitingCount} note="Memerlukan persetujuan" icon="alert" tone="amber" />
          <StatCard label="Disetujui" value={approvedCount} note="Kunjungan aktif / terjadwal" icon="check" tone="green" />
        </div>
      )}

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>Permintaan kunjungan</h2>
            <p>
              Menampilkan {filteredArrivals.length} dari {allArrivals.length} permintaan kedatangan.
            </p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label="Filter status kedatangan"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">Semua status</option>
              <option value="Menunggu">Menunggu</option>
              <option value="Disetujui">Disetujui</option>
              <option value="Ditolak">Ditolak</option>
              <option value="Selesai">Selesai</option>
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder="Cari pengunjung, customer, lokasi..." />
          </div>
        </div>
        {error ? (
          <ErrorState title="Gagal memuat permintaan kedatangan" message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={5} columns={6} />
        ) : (
          <DataTable columns={columns} rows={filteredArrivals} empty="Belum ada permintaan kedatangan customer." />
        )}
      </section>

      <Toast />
      {reviewTarget && <ArrivalReviewDialog target={reviewTarget} onClose={() => setReviewTarget(null)} onSubmit={review} />}
    </>
  );
}

function ArrivalReviewDialog({ target, onClose, onSubmit }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const reviewNote = String(new FormData(event.currentTarget).get("reviewNote") || "");
    try {
      await onSubmit(reviewNote);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Permintaan ${target.status.toLowerCase()}`} onClose={onClose}>
      <form className="modal-form" onSubmit={submit}>
        <p className="arrival-review-summary">
          <strong>{target.arrival.visitorName}</strong> · {target.arrival.customerName}
          <br />
          {formatWibTimestamp(target.arrival.visitAt)} · {target.arrival.location}
        </p>
        <label>
          Catatan untuk customer (opsional)
          <textarea
            name="reviewNote"
            rows={3}
            maxLength={500}
            placeholder="Syarat akses atau informasi tambahan untuk kunjungan."
          />
        </label>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" variant={target.status === "Ditolak" ? "reject" : "primary"} disabled={busy}>
            {busy ? "Menyimpan..." : "Konfirmasi"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
