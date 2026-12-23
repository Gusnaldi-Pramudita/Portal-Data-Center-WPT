import { useState } from "react";
import { api, formatDate } from "../../api.js";
import { Button, DataTable, ErrorState, InlineNotice, Modal, PageHeading, StatusBadge, TableSkeleton, useToast } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

const categories = ["Server", "Jaringan", "Daya", "Penyimpanan", "Lainnya"];

function localDateValue() {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date())
    .reduce((values, part) => ({ ...values, [part.type]: part.value }), {});
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function displayDate(value) {
  if (!value) return "—";
  return new Date(`${value}T12:00:00+07:00`).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", year: "numeric" });
}

export default function CustomerInventoryPage() {
  const { data, loading, error, reload } = useResource("/api/customer/inventory");
  const [requestOpen, setRequestOpen] = useState(false);
  const { Toast, show } = useToast();
  const storedItems = (data || []).filter((item) => item.direction === "Masuk" && item.status === "Tersimpan");
  const columns = [
    { key: "asset", label: "PERANGKAT / SERIAL", render: (item) => <div><strong>{item.name}</strong><small className="cell-sub">{item.category} · SN {item.serial}</small><small className="cell-sub">ID aset {item.id}</small></div> },
    { key: "direction", label: "PERGERAKAN", render: (item) => <div><strong>Barang {item.direction.toLowerCase()}</strong><small className="cell-sub">{item.sourceLocation ? `${item.sourceLocation} → ${item.location}` : item.location}</small></div> },
    { key: "date", label: "WAKTU", render: (item) => <div><strong>Request {formatDate(item.requestedAt || item.date, true)}</strong><small className="cell-sub">Rencana {displayDate(item.plannedDate)}</small>{item.reviewedAt && <small className="cell-sub">Diproses {formatDate(item.reviewedAt, true)}</small>}</div> },
    { key: "requester", label: "PIC / PEMOHON", render: (item) => <div><strong>{item.pic || "—"}</strong><small className="cell-sub">Diajukan oleh {item.requestedBy || item.pic || "Admin WPT"}</small></div> },
    { key: "approval", label: "AUDIT / APPROVAL", render: (item) => <div><strong>{item.approval?.id || item.approvalId || "Catatan aset"}</strong><small className="cell-sub">{item.approval?.reviewer ? `Direview ${item.approval.reviewer}` : item.reviewer ? `Direview ${item.reviewer}` : "Menunggu review WPT"}</small></div> },
    { key: "status", label: "STATUS", render: (item) => <StatusBadge value={item.status} /> }
  ];

  async function submitRequest(values) {
    const result = await api("/api/customer/inventory", { method: "POST", body: values });
    setRequestOpen(false);
    show(`Request ${result.approval.id} tercatat. ${result.notification?.message || "Menunggu persetujuan WPT."}`);
    await reload();
  }

  return <>
    <PageHeading eyebrow="CUSTOMER / ASSET AUDIT" title="Pergerakan barang" description="Ajukan barang colocation masuk atau keluar dan pantau jejak persetujuannya." action={<Button icon="plus" onClick={() => setRequestOpen(true)}>Request pergerakan</Button>} />
    <div style={{ marginBottom: "16px" }}><InlineNotice>Semua pergerakan perlu persetujuan Admin WPT — barang baru hanya masuk ke daftar server aktif setelah disetujui, dan barang keluar tetap tercatat dalam riwayat audit.</InlineNotice></div>
    <section className="panel"><div className="table-toolbar"><div><h2>Riwayat inventaris customer</h2><p>{data?.length || 0} catatan aset dan permintaan pergerakan.</p></div></div>{error ? <ErrorState title="Gagal memuat riwayat inventaris" message={error} onRetry={reload} /> : loading ? <TableSkeleton rows={5} columns={columns.length} /> : <DataTable columns={columns} rows={data || []} empty="Belum ada riwayat aset. Buat request barang masuk untuk memulai." />}</section>
    <Toast />
    {requestOpen && <InventoryRequestDialog storedItems={storedItems} onClose={() => setRequestOpen(false)} onSubmit={submitRequest} />}
  </>;
}

function InventoryRequestDialog({ storedItems, onClose, onSubmit }) {
  const [direction, setDirection] = useState("Masuk");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      await onSubmit(values);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return <Modal title={`Request barang ${direction.toLowerCase()}`} onClose={onClose}>
    <form className="modal-form" onSubmit={submit}>
      <label>Arah pergerakan<select name="direction" value={direction} onChange={(event) => setDirection(event.target.value)}><option value="Masuk">Barang masuk ke Data Center</option><option value="Keluar" disabled={!storedItems.length}>Barang keluar dari Data Center</option></select></label>
      {direction === "Masuk" ? <>
        <label>Kategori perangkat<select name="category" defaultValue="Server" required>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
        <label>Nama perangkat<input name="name" maxLength={160} placeholder="Contoh: Server Dell PowerEdge R750" required /></label>
        <label>Serial number<input name="serial" maxLength={120} required /></label>
        <label>Lokasi / posisi rack yang dituju<input name="location" maxLength={120} placeholder="Contoh: A-03-U18" required /></label>
      </> : <>
        <label>Perangkat yang akan keluar<select name="itemId" required defaultValue=""><option value="" disabled>Pilih perangkat tersimpan</option>{storedItems.map((item) => <option key={item.id} value={item.id}>{item.name} · SN {item.serial} · {item.location}</option>)}</select></label>
        <label>Tujuan setelah keluar dari Data Center<input name="location" maxLength={120} placeholder="Alamat / lokasi tujuan perangkat" required /></label>
      </>}
      <label>PIC customer<input name="pic" maxLength={100} placeholder="Nama penanggung jawab pergerakan barang" required /></label>
      <label>Tanggal rencana pergerakan<input name="plannedDate" type="date" min={localDateValue()} defaultValue={localDateValue()} required /></label>
      <label>Alasan / keperluan<textarea name="notes" rows={3} maxLength={500} placeholder="Jelaskan kebutuhan pemasangan, penggantian, atau pengambilan perangkat." required /></label>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><Button type="button" variant="secondary" onClick={onClose}>Batal</Button><Button type="submit" disabled={busy}>{busy ? "Mengirim request..." : "Kirim untuk persetujuan"}</Button></div>
    </form>
  </Modal>;
}
