import { useMemo, useState } from "react";
import { api } from "../../api.js";
import { useAuth } from "../../auth.jsx";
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

export default function CustomerTicketsPage() {
  const { t } = useT();
  const { user } = useAuth();
  const canView = user.permissions?.tickets === true;
  const canRequest = user.permissions?.requestSmartHands === true;
  const { data, loading, error, reload } = useResource("/api/customer/tickets", canView);
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const { Toast, show } = useToast();

  const allTickets = data || [];
  const activeCount = useMemo(() => allTickets.filter((t) => t.status !== "Selesai").length, [allTickets]);

  const filteredTickets = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allTickets.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (!term) return true;
      return `${t.id || ""} ${t.title || ""} ${t.location || ""} ${t.assignee || ""}`.toLowerCase().includes(term);
    });
  }, [allTickets, query, statusFilter]);

  const statusLabels = {
    all: t("ct.allStatus"),
    Menunggu: t("ct.statusPending"),
    "Dalam proses": t("ct.statusInProgress"),
    Selesai: t("ct.statusCompleted")
  };

  const columns = [
    { key: "id", label: t("ct.refHeader") },
    {
      key: "title",
      label: t("ct.titleHeader"),
      render: (row) => (
        <div>
          <strong>{row.title}</strong>
          <small className="cell-sub">{row.description}</small>
        </div>
      )
    },
    { key: "location", label: t("ct.locationHeader") },
    { key: "priority", label: t("ct.priorityHeader"), render: (row) => row.priority === "Tinggi" ? t("ct.priority_Tinggi") : row.priority === "Kritis" ? t("ct.priority_Kritis") : row.priority },
    {
      key: "status",
      label: t("ct.statusHeader"),
      render: (row) => <IncidentStatusBadge status={row.status} />
    },
    {
      key: "assignee",
      label: t("ct.assigneeHeader"),
      render: (row) => (row.assignee && row.assignee !== "Belum ditugaskan" ? row.assignee : t("ct.unassigned"))
    },
    { key: "updatedAt", label: t("ct.updatedHeader"), render: (row) => formatWibTimestamp(row.updatedAt) }
  ];

  const fields = [
    { name: "title", label: t("ct.fieldTitle"), placeholder: t("ct.fieldTitlePlaceholder") },
    {
      name: "description",
      label: t("ct.fieldDescription"),
      type: "textarea",
      placeholder: t("ct.fieldDescriptionPlaceholder")
    },
    { name: "location", label: t("ct.fieldLocation"), placeholder: t("ct.fieldLocationPlaceholder") },
    {
      name: "priority",
      label: t("ct.fieldPriority"),
      type: "select",
      options: ["Normal", "Tinggi", "Kritis"].map((value) => ({ value, label: t(`ct.priority_${value}`) }))
    }
  ];

  async function create(values) {
    const result = await api("/api/customer/tickets", { method: "POST", body: values });
    show(
      result.notification?.message
        ? `${t("ct.successPrefix")} ${result.notification.message}`
        : t("ct.successFallback")
    );
    await reload();
  }

  return (
    <>
      <PageHeading
        eyebrow={t("ct.pageEyebrow")}
        title={t("ct.pageTitle")}
        description={t("ct.pageDescription")}
        action={
          canRequest ? (
            <Button icon="plus" onClick={() => setCreateOpen(true)}>
              {t("ct.requestService")}
            </Button>
          ) : null
        }
      />

      {canView && !loading && !error && (
        <div className="stats-grid">
          <StatCard label={t("ct.statTotal")} value={allTickets.length} note={t("ct.statTotalNote")} icon="ticket" tone="blue" />
          <StatCard label={t("ct.statActive")} value={activeCount} note={t("ct.statActiveNote")} icon="activity" tone="amber" />
        </div>
      )}

      {canView && (
        <section className="panel">
          <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
            <div>
              <h2>{t("ct.listTitle")}</h2>
              <p>
                {t("ct.listSummary", { filtered: filteredTickets.length, total: allTickets.length })}
              </p>
            </div>
            <div className="toolbar-controls">
              <select
                className="table-select"
                aria-label={t("ct.filterStatus")}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                {Object.entries(statusLabels).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <SearchBox value={query} onChange={setQuery} placeholder={t("ct.searchPlaceholder")} />
            </div>
          </div>
          {error ? (
            <ErrorState title={t("ct.loadError")} message={error} onRetry={reload} />
          ) : loading ? (
            <TableSkeleton rows={4} columns={columns.length} />
          ) : (
            <DataTable columns={columns} rows={filteredTickets} empty={t("ct.empty")} />
          )}
        </section>
      )}

      {!canView && canRequest && (
        <InlineNotice>{t("ct.notice")}</InlineNotice>
      )}

      <Toast />
      {createOpen && canRequest && (
        <FormModal
          title={t("ct.createTitle")}
          fields={fields}
          submitLabel={t("ct.submitLabel")}
          onClose={() => setCreateOpen(false)}
          onSubmit={create}
        />
      )}
    </>
  );
}
