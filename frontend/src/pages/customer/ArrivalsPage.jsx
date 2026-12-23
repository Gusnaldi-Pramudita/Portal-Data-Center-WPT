import { useMemo, useState } from "react";
import { api } from "../../api.js";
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

function localDateTimeValue() {
  return new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function CustomerArrivalsPage() {
  const { data, loading, error, reload } = useResource("/api/customer/arrivals");
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const { Toast, show } = useToast();

  const allArrivals = data || [];
  const waitingCount = useMemo(() => allArrivals.filter((a) => a.status === "Menunggu").length, [allArrivals]);

  const filteredArrivals = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allArrivals.filter((a) => {
      if (statusFilter !== "all" && a.status !== statusFilter) return false;
      if (!term) return true;
      return `${a.visitorName || ""} ${a.purpose || ""} ${a.location || ""}`.toLowerCase().includes(term);
    });
  }, [allArrivals, query, statusFilter]);

  const columns = [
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
          <small className="cell-sub">Diajukan oleh {row.requesterName}</small>
        </div>
      )
    },
    {
      key: "visitAt",
      label: "WAKTU KEDATANGAN (WIB)",
      render: (row) => formatWibTimestamp(row.visitAt)
    },
    {
      key: "purpose",
      label: "TUJUAN",
      render: (row) => (
        <div>
          <strong>{row.purpose}</strong>
          <small className="cell-sub">{row.equipment || "Tanpa kebutuhan alat khusus"}</small>
          {row.companionNames?.length > 0 && (
            <small className="cell-sub">Pengunjung lain: {row.companionNames.join(", ")}</small>
          )}
        </div>
      )
    },
    {
      key: "location",
      label: "LOKASI",
      render: (row) => (
        <div>
          {row.location}
          <small className="cell-sub">
            {row.visitorCount} pengunjung · {row.durationHours} jam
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
        </div>
      )
    }
  ];

  const fields = [
    { name: "visitorName", label: "Nama lengkap pemohon/pengunjung utama", placeholder: "Nama sesuai identitas yang dibawa" },
    { name: "visitorCompany", label: "Perusahaan/organisasi", placeholder: "Nama perusahaan yang berkunjung" },
    { name: "visitorEmail", label: "Email kontak pengunjung", type: "email", placeholder: "nama@perusahaan.co.id" },
    { name: "visitorPhone", label: "Nomor telepon", type: "tel", placeholder: "+62 812 3456 7890" },
    { name: "visitAt", label: "Tanggal & waktu kedatangan (WIB)", type: "datetime-local", min: localDateTimeValue() },
    { name: "visitorCount", label: "Jumlah pengunjung", type: "number", min: 1, max: 20, value: 1 },
    {
      name: "companionNames",
      label: "Nama lengkap pengunjung lain (wajib jika jumlah lebih dari 1)",
      type: "textarea",
      placeholder: "Satu nama per baris, tidak perlu diisi untuk satu pengunjung",
      required: false
    },
    {
      name: "durationHours",
      label: "Durasi kunjungan (jam)",
      type: "select",
      value: "1",
      options: Array.from({ length: 12 }, (_, index) => ({ value: String(index + 1), label: `${index + 1} jam` }))
    },
    { name: "location", label: "Area / lokasi tujuan", placeholder: "Contoh: Data Hall A, Rack A-03" },
    { name: "purpose", label: "Tujuan kunjungan", type: "textarea", placeholder: "Jelaskan pekerjaan atau agenda di Data Center." },
    {
      name: "equipment",
      label: "Peralatan yang dibawa (opsional)",
      type: "textarea",
      placeholder: "Laptop, kabel console, alat ukur, atau perangkat lain",
      required: false
    },
    {
      name: "notes",
      label: "Kebutuhan tambahan (opsional)",
      type: "textarea",
      placeholder: "Contoh: perlu pendampingan WPT atau akses area tertentu",
      required: false
    }
  ];

  async function create(values) {
    const result = await api("/api/customer/arrivals", { method: "POST", body: values });
    show(
      result.notification?.message
        ? `Permintaan kedatangan tercatat. ${result.notification.message}`
        : "Permintaan kedatangan dikirim untuk ditinjau Admin WPT."
    );
    await reload();
  }

  return (
    <>
      <PageHeading
        eyebrow="CUSTOMER / DATA CENTER ACCESS"
        title="Kedatangan Data Center"
        description="Ajukan jadwal kunjungan terlebih dahulu. Kedatangan memerlukan persetujuan Admin WPT."
        action={
          <Button icon="plus" onClick={() => setCreateOpen(true)}>
            Request kedatangan
          </Button>
        }
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label="Total kunjungan" value={allArrivals.length} note="Permintaan kunjungan perusahaan" icon="users" tone="blue" />
          <StatCard label="Menunggu persetujuan" value={waitingCount} note="Sedang ditinjau Admin WPT" icon="alert" tone="amber" />
        </div>
      )}

      <div style={{ marginBottom: "16px" }}>
        <InlineNotice>
          Persetujuan diperlukan — jangan masukkan nomor KTP atau dokumen identitas ke catatan; verifikasi dilakukan petugas saat kedatangan.
        </InlineNotice>
      </div>

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>Riwayat permintaan</h2>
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
            <SearchBox value={query} onChange={setQuery} placeholder="Cari pengunjung, tujuan, lokasi..." />
          </div>
        </div>
        {error ? (
          <ErrorState title="Gagal memuat permintaan kedatangan" message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={4} columns={5} />
        ) : (
          <DataTable columns={columns} rows={filteredArrivals} empty="Belum ada permintaan kedatangan." />
        )}
      </section>

      <Toast />
      {createOpen && (
        <FormModal
          title="Request kedatangan"
          fields={fields}
          submitLabel="Kirim untuk persetujuan"
          onClose={() => setCreateOpen(false)}
          onSubmit={create}
        />
      )}
    </>
  );
}
