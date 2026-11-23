import { useState } from "react";
import { api, formatDate } from "../../api.js";
import { Button, DataTable, Modal, PageHeading, StatusBadge, TableSkeleton, useToast } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function ArrivalsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/arrivals");
  const [reviewTarget, setReviewTarget] = useState(null);
  const { Toast, show } = useToast();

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
    { key: "id", label: "REFERENSI", render: (row) => <div><strong>{row.id}</strong><small className="cell-sub">{row.customerName}</small></div> },
    { key: "visitorName", label: "PENGUNJUNG", render: (row) => <div><strong>{row.visitorName}</strong><small className="cell-sub">{row.visitorCompany}</small><small className="cell-sub">{row.visitorEmail} · {row.visitorPhone}</small>{row.companionNames?.length > 0 && <small className="cell-sub">Pengunjung lain: {row.companionNames.join(", ")}</small>}<small className="cell-sub">Diminta oleh {row.requesterName}</small></div> },
    { key: "visitAt", label: "JADWAL", render: (row) => <div>{formatDate(row.visitAt, true)}<small className="cell-sub">{row.durationHours} jam · {row.visitorCount} orang</small></div> },
    { key: "purpose", label: "TUJUAN & LOKASI", render: (row) => <div><strong>{row.purpose}</strong><small className="cell-sub">{row.location}</small><small className="cell-sub">{row.equipment || "Tanpa alat khusus"}{row.notes ? ` · ${row.notes}` : ""}</small></div> },
    { key: "status", label: "STATUS", render: (row) => <div><StatusBadge value={row.status} />{row.reviewNote && <small className="cell-sub">{row.reviewNote}</small>}{row.reviewer && <small className="cell-sub">Review: {row.reviewer}</small>}</div> },
    { key: "actions", label: "TINDAKAN", render: (row) => row.status === "Menunggu"
      ? <div className="button-row"><button className="button button-approve" onClick={() => setReviewTarget({ arrival: row, status: "Disetujui" })}>Setujui</button><button className="button button-reject" onClick={() => setReviewTarget({ arrival: row, status: "Ditolak" })}>Tolak</button></div>
      : row.status === "Disetujui"
        ? <Button variant="secondary" onClick={() => setReviewTarget({ arrival: row, status: "Selesai" })}>Tandai selesai</Button>
        : "—" }
  ];

  return <>
    <PageHeading eyebrow="INTERNAL / ACCESS CONTROL" title="Kedatangan Data Center" description="Tinjau jadwal kunjungan customer, kebutuhan akses, dan status persetujuan." />
    <section className="panel"><div className="table-toolbar"><div><h2>Permintaan kunjungan</h2><p>{data?.filter((arrival) => arrival.status === "Menunggu").length || 0} permintaan menunggu review.</p></div></div>{error ? <div className="notice notice-error">{error}</div> : loading ? <TableSkeleton rows={5} columns={6} /> : <DataTable columns={columns} rows={data || []} empty="Belum ada permintaan kedatangan customer." />}</section>
    <Toast />
    {reviewTarget && <ArrivalReviewDialog target={reviewTarget} onClose={() => setReviewTarget(null)} onSubmit={review} />}
  </>;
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

  return <Modal title={`Permintaan ${target.status.toLowerCase()}`} onClose={onClose}>
    <form className="modal-form" onSubmit={submit}>
      <p className="arrival-review-summary"><strong>{target.arrival.visitorName}</strong> · {target.arrival.customerName}<br />{formatDate(target.arrival.visitAt, true)} · {target.arrival.location}</p>
      <label>Catatan untuk customer (opsional)<textarea name="reviewNote" rows={3} maxLength={500} placeholder="Syarat akses atau informasi tambahan untuk kunjungan." /></label>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><Button type="button" variant="secondary" onClick={onClose}>Batal</Button><Button type="submit" variant={target.status === "Ditolak" ? "reject" : "primary"} disabled={busy}>{busy ? "Menyimpan..." : "Konfirmasi"}</Button></div>
    </form>
  </Modal>;
}
