import { useState } from "react";
import { api, formatDate } from "../../api.js";
import { Button, DataTable, FormModal, PageHeading, StatusBadge, TableSkeleton, useToast } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

function localDateTimeValue() {
  return new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function CustomerArrivalsPage() {
  const { data, loading, error, reload } = useResource("/api/customer/arrivals");
  const [createOpen, setCreateOpen] = useState(false);
  const { Toast, show } = useToast();
  const columns = [
    { key: "visitorName", label: "PENGUNJUNG", render: (row) => <div><strong>{row.visitorName}</strong><small className="cell-sub">{row.visitorCompany}</small><small className="cell-sub">{row.visitorEmail} · {row.visitorPhone}</small><small className="cell-sub">Diajukan oleh {row.requesterName}</small></div> },
    { key: "visitAt", label: "WAKTU KEDATANGAN", render: (row) => formatDate(row.visitAt, true) },
    { key: "purpose", label: "TUJUAN", render: (row) => <div><strong>{row.purpose}</strong><small className="cell-sub">{row.equipment || "Tanpa kebutuhan alat khusus"}</small>{row.companionNames?.length > 0 && <small className="cell-sub">Pengunjung lain: {row.companionNames.join(", ")}</small>}</div> },
    { key: "location", label: "LOKASI", render: (row) => <div>{row.location}<small className="cell-sub">{row.visitorCount} pengunjung · {row.durationHours} jam</small></div> },
    { key: "status", label: "STATUS", render: (row) => <div><StatusBadge value={row.status} />{row.reviewNote && <small className="cell-sub">{row.reviewNote}</small>}</div> }
  ];
  const fields = [
    { name: "visitorName", label: "Nama lengkap pemohon/pengunjung utama", placeholder: "Nama sesuai identitas yang dibawa" },
    { name: "visitorCompany", label: "Perusahaan/organisasi", placeholder: "Nama perusahaan yang berkunjung" },
    { name: "visitorEmail", label: "Email kontak pengunjung", type: "email", placeholder: "nama@perusahaan.co.id" },
    { name: "visitorPhone", label: "Nomor telepon", type: "tel", placeholder: "+62 812 3456 7890" },
    { name: "visitAt", label: "Tanggal & waktu kedatangan (WIB)", type: "datetime-local", min: localDateTimeValue() },
    { name: "visitorCount", label: "Jumlah pengunjung", type: "number", min: 1, max: 20, value: 1 },
    { name: "companionNames", label: "Nama lengkap pengunjung lain (wajib jika jumlah lebih dari 1)", type: "textarea", placeholder: "Satu nama per baris, tidak perlu diisi untuk satu pengunjung", required: false },
    { name: "durationHours", label: "Durasi kunjungan (jam)", type: "select", value: "1", options: Array.from({ length: 12 }, (_, index) => ({ value: String(index + 1), label: `${index + 1} jam` })) },
    { name: "location", label: "Area / lokasi tujuan", placeholder: "Contoh: Data Hall A, Rack A-03" },
    { name: "purpose", label: "Tujuan kunjungan", type: "textarea", placeholder: "Jelaskan pekerjaan atau agenda di Data Center." },
    { name: "equipment", label: "Peralatan yang dibawa (opsional)", type: "textarea", placeholder: "Laptop, kabel console, alat ukur, atau perangkat lain", required: false },
    { name: "notes", label: "Kebutuhan tambahan (opsional)", type: "textarea", placeholder: "Contoh: perlu pendampingan WPT atau akses area tertentu", required: false }
  ];

  async function create(values) {
    const result = await api("/api/customer/arrivals", { method: "POST", body: values });
    show(result.notification?.message
      ? `Permintaan kedatangan tercatat. ${result.notification.message}`
      : "Permintaan kedatangan dikirim untuk ditinjau Admin WPT.");
    await reload();
  }

  return <>
    <PageHeading eyebrow="CUSTOMER / DATA CENTER ACCESS" title="Kedatangan Data Center" description="Ajukan kunjungan terlebih dahulu. Kedatangan memerlukan persetujuan Admin WPT." action={<Button icon="plus" onClick={() => setCreateOpen(true)}>Request kedatangan</Button>} />
    <div className="notice notice-info"><span className="audit-live-dot" /><span><strong>Persetujuan diperlukan</strong><small>Isi kontak pengunjung dan kebutuhan kunjungan dengan benar. Jangan masukkan nomor KTP atau dokumen identitas ke catatan; verifikasi dilakukan petugas saat kedatangan.</small></span></div>
    <section className="panel"><div className="table-toolbar"><div><h2>Riwayat permintaan</h2><p>Status persetujuan kunjungan untuk perusahaan Anda.</p></div></div>{error ? <div className="notice notice-error">{error}</div> : loading ? <TableSkeleton rows={4} columns={5} /> : <DataTable columns={columns} rows={data || []} empty="Belum ada permintaan kedatangan." />}</section>
    <Toast />
    {createOpen && <FormModal title="Request kedatangan" fields={fields} submitLabel="Kirim untuk persetujuan" onClose={() => setCreateOpen(false)} onSubmit={create} />}
  </>;
}
