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
import { useT } from "../../i18n.jsx";
import { formatWibTimestamp } from "../../utils/operationalStatus.js";

function localDateTimeValue() {
  return new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function CustomerArrivalsPage() {
  const { t } = useT();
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

  const statusLabels = {
    all: t("ca.allStatus"),
    Menunggu: t("ca.statusPending"),
    Disetujui: t("ca.statusApproved"),
    Ditolak: t("ca.statusRejected"),
    Selesai: t("ca.statusCompleted")
  };

  const columns = [
    {
      key: "visitorName",
      label: t("ca.visitorHeader"),
      render: (row) => (
        <div>
          <strong>{row.visitorName}</strong>
          <small className="cell-sub">{row.visitorCompany}</small>
          <small className="cell-sub">
            {row.visitorEmail} · {row.visitorPhone}
          </small>
          <small className="cell-sub">{t("ca.requestedBy", { name: row.requesterName })}</small>
        </div>
      )
    },
    {
      key: "visitAt",
      label: t("ca.visitHeader"),
      render: (row) => formatWibTimestamp(row.visitAt)
    },
    {
      key: "purpose",
      label: t("ca.purposeHeader"),
      render: (row) => (
        <div>
          <strong>{row.purpose}</strong>
          <small className="cell-sub">{row.equipment || t("ca.noEquipment")}</small>
          {row.companionNames?.length > 0 && (
            <small className="cell-sub">{t("ca.companions", { names: row.companionNames.join(", ") })}</small>
          )}
        </div>
      )
    },
    {
      key: "location",
      label: t("ca.locationHeader"),
      render: (row) => (
        <div>
          {row.location}
          <small className="cell-sub">
            {t("ca.visitDetail", { count: row.visitorCount, hours: row.durationHours })}
          </small>
        </div>
      )
    },
    {
      key: "status",
      label: t("ca.statusHeader"),
      render: (row) => (
        <div>
          <IncidentStatusBadge status={row.status} />
          {row.reviewNote && <small className="cell-sub">{row.reviewNote}</small>}
        </div>
      )
    }
  ];

  const fields = [
    { name: "visitorName", label: t("ca.fieldVisitorName"), placeholder: t("ca.fieldVisitorNamePlaceholder") },
    { name: "visitorCompany", label: t("ca.fieldCompany"), placeholder: t("ca.fieldCompanyPlaceholder") },
    { name: "visitorEmail", label: t("ca.fieldEmail"), type: "email", placeholder: t("ca.fieldEmailPlaceholder") },
    { name: "visitorPhone", label: t("ca.fieldPhone"), type: "tel", placeholder: t("ca.fieldPhonePlaceholder") },
    { name: "visitAt", label: t("ca.fieldVisitAt"), type: "datetime-local", min: localDateTimeValue() },
    { name: "visitorCount", label: t("ca.fieldVisitorCount"), type: "number", min: 1, max: 20, value: 1 },
    {
      name: "companionNames",
      label: t("ca.fieldCompanions"),
      type: "textarea",
      placeholder: t("ca.fieldCompanionsPlaceholder"),
      required: false
    },
    {
      name: "durationHours",
      label: t("ca.fieldDuration"),
      type: "select",
      value: "1",
      options: Array.from({ length: 12 }, (_, index) => ({ value: String(index + 1), label: t("ca.durationHour", { count: index + 1 }) }))
    },
    { name: "location", label: t("ca.fieldLocation"), placeholder: t("ca.fieldLocationPlaceholder") },
    { name: "purpose", label: t("ca.fieldPurpose"), type: "textarea", placeholder: t("ca.fieldPurposePlaceholder") },
    {
      name: "equipment",
      label: t("ca.fieldEquipment"),
      type: "textarea",
      placeholder: t("ca.fieldEquipmentPlaceholder"),
      required: false
    },
    {
      name: "notes",
      label: t("ca.fieldNotes"),
      type: "textarea",
      placeholder: t("ca.fieldNotesPlaceholder"),
      required: false
    }
  ];

  async function create(values) {
    const result = await api("/api/customer/arrivals", { method: "POST", body: values });
    show(
      result.notification?.message
        ? `${t("ca.successPrefix")} ${result.notification.message}`
        : t("ca.successFallback")
    );
    await reload();
  }

  return (
    <>
      <PageHeading
        eyebrow={t("ca.pageEyebrow")}
        title={t("ca.pageTitle")}
        description={t("ca.pageDescription")}
        action={
          <Button icon="plus" onClick={() => setCreateOpen(true)}>
            {t("ca.requestArrival")}
          </Button>
        }
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label={t("ca.statTotal")} value={allArrivals.length} note={t("ca.statTotalNote")} icon="users" tone="blue" />
          <StatCard label={t("ca.statWaiting")} value={waitingCount} note={t("ca.statWaitingNote")} icon="alert" tone="amber" />
        </div>
      )}

      <div style={{ marginBottom: "16px" }}>
        <InlineNotice>{t("ca.notice")}</InlineNotice>
      </div>

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>{t("ca.listTitle")}</h2>
            <p>
              {t("ca.listSummary", { filtered: filteredArrivals.length, total: allArrivals.length })}
            </p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label={t("ca.filterStatus")}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              {Object.entries(statusLabels).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder={t("ca.searchPlaceholder")} />
          </div>
        </div>
        {error ? (
          <ErrorState title={t("ca.loadError")} message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={4} columns={5} />
        ) : (
          <DataTable columns={columns} rows={filteredArrivals} empty={t("ca.empty")} />
        )}
      </section>

      <Toast />
      {createOpen && (
        <FormModal
          title={t("ca.createTitle")}
          fields={fields}
          submitLabel={t("ca.submitLabel")}
          onClose={() => setCreateOpen(false)}
          onSubmit={create}
        />
      )}
    </>
  );
}
