import { useState } from "react";
import { api } from "../../api.js";
import { Button, CardGridSkeleton, FormModal, PageHeading, StatusBadge, useToast } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function CabinetsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/cabinets");
  const [editing, setEditing] = useState(null);
  const { Toast, show } = useToast();

  async function saveCabinet(values) {
    const body = { ...values, totalU: Number(values.totalU), usedU: Number(values.usedU), items: values.items.split(",").map((item) => item.trim()).filter(Boolean) };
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

  return <>
    <PageHeading eyebrow="INTERNAL / INFRASTRUCTURE" title="Rak kabinet" description="Pantau kapasitas unit rack dan kelola perangkat per data hall." action={<Button icon="plus" onClick={() => setEditing({})}>Tambah kabinet</Button>} />
    {error && <div className="notice notice-error">{error}</div>}
    {error ? null : loading ? <CardGridSkeleton count={6} /> : <div className="cabinet-grid">{data.map((cabinet) => {
      const percent = Math.round(cabinet.usedU / cabinet.totalU * 100);
      return <article className="cabinet-card" key={cabinet.id}>
        <div className="cabinet-card-top"><span className="cabinet-icon"><span className="rack-glyph">▥</span></span><StatusBadge value={cabinet.status} /></div>
        <h2>{cabinet.name}</h2><p>{cabinet.room}</p>
        <div className="rack-units" aria-label={`${cabinet.usedU} dari ${cabinet.totalU} unit terpakai`}><div className={`rack-fill ${percent >= 85 ? "fill-high" : percent >= 60 ? "fill-mid" : ""}`} style={{ width: `${percent}%` }} /></div>
        <div className="rack-stats"><span>Kapasitas terpakai</span><strong>{cabinet.usedU} <small>/ {cabinet.totalU} U</small></strong></div>
        <div className="progress-track"><span className={percent >= 85 ? "fill-high" : percent >= 60 ? "fill-mid" : ""} style={{ width: `${percent}%` }} /></div>
        <div className="cabinet-details"><span>{percent}% terisi</span><span>{cabinet.power} daya</span></div>
        <div className="tag-list">{cabinet.items.map((item) => <span key={item}>{item}</span>)}</div>
        <Button variant="secondary" className="cabinet-edit" onClick={() => setEditing(cabinet)}>Edit kabinet</Button>
      </article>;
    })}</div>}
    <Toast />
    {editing && <FormModal title={editing.id ? "Edit kabinet" : "Tambah kabinet"} fields={fields} onClose={() => setEditing(null)} onSubmit={saveCabinet} />}
  </>;
}
