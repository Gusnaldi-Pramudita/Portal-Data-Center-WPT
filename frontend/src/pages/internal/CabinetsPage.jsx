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
import { useT } from "../../i18n.jsx";

export default function CabinetsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/cabinets");
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState("");
  const [roomFilter, setRoomFilter] = useState("all");
  const { Toast, show } = useToast();
  const { t } = useT();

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
    show(t(editing ? "cabinet.updated" : "cabinet.created"));
    setEditing(null);
    await reload();
  }

  const fields = [
    { name: "name", label: t("cabinet.name"), placeholder: "A-04", value: editing?.name },
    { name: "room", label: t("cabinet.room"), placeholder: "Data Hall A", value: editing?.room },
    { name: "totalU", label: t("cabinet.totalU"), type: "number", min: 1, max: 100, value: editing?.totalU || 42 },
    { name: "usedU", label: t("cabinet.usedU"), type: "number", min: 0, max: editing?.totalU || 42, value: editing?.usedU || 0 },
    { name: "power", label: t("cabinet.power"), placeholder: "4.2 kW", value: editing?.power === "—" ? "" : editing?.power || "", required: false },
    { name: "items", label: t("cabinet.items"), value: editing?.items?.join(", ") || "", required: false }
  ];

  return (
    <>
      <PageHeading
        eyebrow={t("cabinet.pageEyebrow")}
        title={t("cabinet.pageTitle")}
        description={t("cabinet.pageDescription")}
        action={
          <Button icon="plus" onClick={() => setEditing({})}>
            {t("cabinet.add")}
          </Button>
        }
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label={t("cabinet.totalCabinet")} value={cabinets.length} note={t("cabinet.totalRooms", { count: rooms.length })} icon="rack" tone="blue" />
          <StatCard label={t("cabinet.totalCapacity")} value={`${totalU} U`} note={t("cabinet.totalCapacityNote")} icon="grid" tone="slate" />
          <StatCard label={t("cabinet.usedU")} value={`${usedU} U`} note={t("cabinet.freeU", { free: Math.max(0, totalU - usedU) })} icon="server" tone="amber" />
          <StatCard label={t("cabinet.avgUsage")} value={`${avgPercent}%`} note={t("cabinet.avgUsageNote")} icon="activity" tone="green" />
        </div>
      )}

      <section className="panel" style={{ marginBottom: "16px" }}>
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>{t("cabinet.listTitle")}</h2>
            <p>{t("cabinet.listSummary", { filtered: filteredCabinets.length, total: cabinets.length })}</p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label={t("cabinet.filterLabel")}
              value={roomFilter}
              onChange={(e) => setRoomFilter(e.target.value)}
            >
              <option value="all">{t("cabinet.allRooms")}</option>
              {rooms.map((room) => (
                <option key={room} value={room}>
                  {room}
                </option>
              ))}
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder={t("cabinet.searchPlaceholder")} />
          </div>
        </div>
      </section>

      {error ? (
        <ErrorState title={t("cabinet.loadError")} message={error} onRetry={reload} />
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
                <div className="rack-units" aria-label={t("cabinet.capacityUsed", { used: cabinet.usedU, total: cabinet.totalU })}>
                  <div
                    className={`rack-fill ${percent >= 85 ? "fill-high" : percent >= 60 ? "fill-mid" : ""}`}
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <div className="rack-stats">
                  <span>{t("cabinet.usedLabel")}</span>
                  <strong>
                    {cabinet.usedU} <small>/ {cabinet.totalU} U</small>
                  </strong>
                </div>
                <div className="cabinet-details">
                  <span>{t("cabinet.percentFilled", { percent })}</span>
                  <span>{t("cabinet.powerLabel", { power: cabinet.power })}</span>
                </div>
                <div className="tag-list">
                  {(cabinet.items || []).map((item) => (
                    <span key={item}>{item}</span>
                  ))}
                </div>
                <Button variant="secondary" className="cabinet-edit" onClick={() => setEditing(cabinet)}>
                  {t("cabinet.edit")}
                </Button>
              </article>
            );
          })}
        </div>
      ) : (
        <section className="panel">
          <EmptyState title={t("cabinet.empty")} icon="rack" />
        </section>
      )}

      <Toast />
      {editing && (
        <FormModal
          title={editing.id ? t("cabinet.editModal") : t("cabinet.addModal")}
          fields={fields}
          onClose={() => setEditing(null)}
          onSubmit={saveCabinet}
        />
      )}
    </>
  );
}
