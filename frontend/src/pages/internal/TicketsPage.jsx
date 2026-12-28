import { useMemo, useState } from "react";
import { api } from "../../api.js";
import {
  ConfirmDialog,
  DataTable,
  ErrorState,
  IncidentStatusBadge,
  PageHeading,
  SearchBox,
  StatCard,
  TableSkeleton,
  useToast
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { useT } from "../../i18n.jsx";
import { formatWibTimestamp } from "../../utils/operationalStatus.js";

export default function TicketsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/tickets");
  const { data: admins, error: adminsError } = useResource("/api/internal/users");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [pendingCompletion, setPendingCompletion] = useState(null);
  const [busy, setBusy] = useState(false);
  const { Toast, show } = useToast();
  const { t } = useT();

  const wptAdmins = (admins || []).filter((entry) => entry.role === "admin");
  const allTickets = data || [];
  const waitingCount = useMemo(() => allTickets.filter((t) => t.status === "Menunggu").length, [allTickets]);
  const inProgressCount = useMemo(() => allTickets.filter((t) => t.status === "Dalam proses").length, [allTickets]);
  const doneCount = useMemo(() => allTickets.filter((t) => t.status === "Selesai").length, [allTickets]);

  const filteredTickets = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allTickets.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (!term) return true;
      return `${t.id || ""} ${t.title || ""} ${t.client || ""} ${t.location || ""} ${t.assignee || ""}`
        .toLowerCase()
        .includes(term);
    });
  }, [allTickets, query, statusFilter, priorityFilter]);

  async function update(ticket, updates) {
    setBusy(true);
    try {
      const result = await api(`/api/internal/tickets/${encodeURIComponent(ticket.id)}`, {
        method: "PATCH",
        body: updates
      });
      if (result.report) show(result.report.message);
      else if (result.notification) show(result.notification.message);
      else show(t("tickets.updated", { id: ticket.id }));
      setPendingCompletion(null);
      await reload();
    } catch (requestError) {
      show(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  const columns = [
    {
      key: "id",
      label: t("tickets.refHeader"),
      render: (row) => (
        <div>
          <strong>{row.id}</strong>
          <small className="cell-sub">{row.client}</small>
        </div>
      )
    },
    {
      key: "title",
      label: t("tickets.titleHeader"),
      render: (row) => (
        <div>
          <strong>{row.title}</strong>
          <small className="cell-sub">{row.description}</small>
        </div>
      )
    },
    { key: "location", label: t("tickets.locationHeader") },
    { key: "priority", label: t("tickets.priorityHeader") },
    {
      key: "assignee",
      label: t("tickets.assigneeHeader"),
      render: (row) =>
        row.status !== "Selesai" ? (
          <select
            className="table-select"
            aria-label={t("tickets.assignLabel", { id: row.id })}
            value={row.assignee}
            onChange={(event) => update(row, { assignee: event.target.value })}
          >
            <option value="Belum ditugaskan">{t("tickets.assignPlaceholder")}</option>
            {row.assignee !== "Belum ditugaskan" &&
              !wptAdmins.some((admin) => admin.name === row.assignee) && (
                <option disabled>{t("tickets.assignHistorical", { name: row.assignee })}</option>
              )}
            {wptAdmins.map((admin) => (
              <option key={admin.id}>{admin.name}</option>
            ))}
          </select>
        ) : (
          row.assignee
        )
    },
    {
      key: "status",
      label: t("tickets.statusHeader"),
      render: (row) => <IncidentStatusBadge status={row.status} />
    },
    {
      key: "updatedAt",
      label: t("tickets.updatedHeader"),
      render: (row) => formatWibTimestamp(row.updatedAt)
    },
    {
      key: "action",
      label: t("tickets.actionHeader"),
      render: (row) =>
        row.status !== "Selesai" ? (
          <select
            className="table-select"
            aria-label={t("tickets.statusLabel", { id: row.id })}
            value={row.status}
            onChange={(event) => {
              const nextStatus = event.target.value;
              if (nextStatus === "Selesai") {
                setPendingCompletion(row);
              } else {
                update(row, { status: nextStatus });
              }
            }}
          >
            <option value="Menunggu">{t("tickets.statusWaiting")}</option>
            <option value="Dalam proses">{t("tickets.statusInProgress")}</option>
            <option value="Selesai">{t("tickets.statusDone")}</option>
          </select>
        ) : (
          "—"
        )
    }
  ];

  return (
    <>
      <PageHeading
        eyebrow={t("tickets.pageEyebrow")}
        title={t("tickets.pageTitle")}
        description={t("tickets.pageDescription")}
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label={t("tickets.statTotal")} value={allTickets.length} note={t("tickets.statTotalNote")} icon="ticket" tone="blue" />
          <StatCard label={t("tickets.statWaiting")} value={waitingCount} note={t("tickets.statWaitingNote")} icon="alert" tone="amber" />
          <StatCard label={t("tickets.statInProgress")} value={inProgressCount} note={t("tickets.statInProgressNote")} icon="activity" tone="blue" />
          <StatCard label={t("tickets.statDone")} value={doneCount} note={t("tickets.statDoneNote")} icon="check" tone="green" />
        </div>
      )}

      {adminsError && <ErrorState title={t("tickets.adminsLoadError")} message={adminsError} />}

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>{t("tickets.listTitle")}</h2>
            <p>
              {t("tickets.listSummary", { filtered: filteredTickets.length, total: allTickets.length })}{" "}
              {t("tickets.listSummaryNote")}
            </p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label={t("tickets.filterStatus")}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">{t("tickets.allStatus")}</option>
              <option value="Menunggu">{t("tickets.statusWaiting")}</option>
              <option value="Dalam proses">{t("tickets.statusInProgress")}</option>
              <option value="Selesai">{t("tickets.statusDone")}</option>
            </select>
            <select
              className="table-select"
              aria-label={t("tickets.filterPriority")}
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
            >
              <option value="all">{t("tickets.allPriorities")}</option>
              <option value="Normal">{t("tickets.priorityNormal")}</option>
              <option value="Tinggi">{t("tickets.priorityHigh")}</option>
              <option value="Kritis">{t("tickets.priorityCritical")}</option>
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder={t("tickets.searchPlaceholder")} />
          </div>
        </div>
        {error ? (
          <ErrorState title={t("tickets.loadError")} message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={5} columns={columns.length} />
        ) : (
          <DataTable columns={columns} rows={filteredTickets} empty={t("tickets.empty")} />
        )}
      </section>

      <Toast />

      {pendingCompletion && (
        <ConfirmDialog
          title={t("tickets.confirmTitle")}
          message={t("tickets.confirmMessage", { id: pendingCompletion.id, title: pendingCompletion.title })}
          confirmLabel={t("tickets.confirmLabel")}
          onConfirm={() => update(pendingCompletion, { status: "Selesai" })}
          onClose={() => setPendingCompletion(null)}
          busy={busy}
        />
      )}
    </>
  );
}
