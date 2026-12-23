import { useMemo, useState } from "react";
import { api } from "../../api.js";
import {
  Button,
  CardGridSkeleton,
  EmptyState,
  ErrorState,
  FormModal,
  PageHeading,
  SearchBox,
  StatCard,
  StatusBadge,
  useToast
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function CabinetsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/cabinets");
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState("");
  const [roomFilter, setRoomFilter] = useState("all");
  const { Toast, show } = useToast();

  const cabinets = data || [];
  const rooms = useMemo(
    () => Array.from(new Set(cabinets.map((cab) => cab.room).filter(Boolean))),
    [cabinets]
  );

  const filteredCabinets = useMemo(() => {
    const term = query.trim().toLowerCase();
    return cabinets.filter((cab) => {
      if (roomFilter !== "all" && cab.room !== roomFilter) return false;
      if (!term) return true;
      return `${cab.name || ""} ${cab.room || ""} ${(cab.items || []).join(" ")}`.toLowerCase().includes(term);
    });
  }, [cabinets, query, roomFilter]);

  const totalU = cabinets.reduce((sum, cab) => sum + Number(cab.totalU || 0), 0);
  const usedU = cabinets.reduce((sum, cab) => sum + Number(cab.usedU || 0), 0);
  const avgPercent = totalU ? Math.round((usedU / totalU) * 100) : 0;

  async function saveCabinet(values) {
    const body = {
      ...values,
      totalU: Number(values.totalU),
      usedU: Number(values.usedU),
      items: values.items
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    };
    const url = editing ? `/api/internal/cabinets/${encodeURIComponent(editing.id)}` : "/api/internal/cabinets";
    await api(url, { method: editing ? "PATCH" : "POST", body });
    show(editing ? "Kabinet diperbarui." : "Kabinet baru ditambahkan.");
    setEditing(null);
    await reload();
  }

  const fields = [
    { name: "name", label: "Nama kabinet", placeholder: "A-04", value: editing?.name },
    { name: "room", label: "Data hall / ruang", placeholder: "Data Hall A", value: editing?.room },
    { name: "totalU", label: "Kapasitas total (U)", type: "number", min: 1, max: 100, value: editing?.totalU || 42 },
    { name: "usedU", label: "Unit terpakai", type: "number", min: 0, max: editing?.totalU || 42, value: editing?.usedU || 0 },
    { name: "power", label: "Daya terpakai", placeholder: "4.2 kW", value: editing?.power === "—" ? "" : editing?.power || "", required: false },
    { name: "items", label: "Perangkat (pisahkan dengan koma)", value: editing?.items?.join(", ") || "", required: false }
  ];

  return (
    <>
      <PageHeading
        eyebrow="INTERNAL / INFRASTRUCTURE"
        title="Rak kabinet & layanan colocation"
        description="Pantau kapasitas unit rack, alokasi daya, dan perangkat pelanggan per data hall."
        action={
          <Button icon="plus" onClick={() => setEditing({})}>
            Tambah kabinet
          </Button>
        }
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label="Total kabinet" value={cabinets.length} note={`${rooms.length} data hall aktif`} icon="rack" tone="blue" />
          <StatCard label="Kapasitas total" value={`${totalU} U`} note="Total ruang rack tersedia" icon="grid" tone="slate" />
          <StatCard label="Unit terpakai" value={`${usedU} U`} note={`${Math.max(0, totalU - usedU)} U masih kosong`} icon="server" tone="amber" />
          <StatCard label="Utilisasi rata-rata" value={`${avgPercent}%`} note="Akumulasi seluruh kabinet" icon="activity" tone="green" />
        </div>
      )}

      <section className="panel" style={{ marginBottom: "16px" }}>
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>Daftar rak kabinet</h2>
            <p>Menampilkan {filteredCabinets.length} dari {cabinets.length} kabinet.</p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label="Filter data hall"
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
            >
              <option value="all">Semua data hall</option>
              {rooms.map((room) => (
                <option key={room} value={room}>
                  {room}
                </option>
              ))}
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder="Cari kabinet, hall, perangkat..." />
          </div>
        </div>
      </section>

      {error ? (
        <ErrorState title="Gagal memuat data kabinet" message={error} onRetry={reload} />
      ) : loading ? (
        <CardGridSkeleton count={6} />
      ) : filteredCabinets.length ? (
        <div className="cabinet-grid">
          {filteredCabinets.map((cabinet) => {
            const percent = cabinet.totalU ? Math.round((cabinet.usedU / cabinet.totalU) * 100) : 0;
            return (
              <article className="cabinet-card" key={cabinet.id}>
                <div className="cabinet-card-top">
                  <span className="cabinet-icon">
                    <span className="rack-glyph">▥</span>
                  </span>
                  <StatusBadge value={cabinet.status} />
                </div>
                <h2>{cabinet.name}</h2>
                <p>{cabinet.room}</p>
                <div className="rack-units" aria-label={`${cabinet.usedU} dari ${cabinet.totalU} unit terpakai`}>
                  <div
                    className={`rack-fill ${percent >= 85 ? "fill-high" : percent >= 60 ? "fill-mid" : ""}`}
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <div className="rack-stats">
                  <span>Kapasitas terpakai</span>
                  <strong>
                    {cabinet.usedU} <small>/ {cabinet.totalU} U</small>
                  </strong>
                </div>
                <div className="cabinet-details">
                  <span>{percent}% terisi</span>
                  <span>{cabinet.power} daya</span>
                </div>
                <div className="tag-list">
                  {(cabinet.items || []).map((item) => (
                    <span key={item}>{item}</span>
                  ))}
                </div>
                <Button variant="secondary" className="cabinet-edit" onClick={() => setEditing(cabinet)}>
                  Edit kabinet
                </Button>
              </article>
            );
          })}
        </div>
      ) : (
        <section className="panel">
          <EmptyState title="Tidak ada kabinet yang cocok dengan filter." icon="rack" />
        </section>
      )}

      <Toast />
      {editing && (
        <FormModal
          title={editing.id ? "Edit kabinet" : "Tambah kabinet"}
          fields={fields}
          onClose={() => setEditing(null)}
          onSubmit={saveCabinet}
        />
      )}
    </>
  );
}
