import { useMemo, useState } from "react";
import { api } from "../../api.js";
import {
  Button,
  ConfirmDialog,
  DataTable,
  ErrorState,
  FormModal,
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

export default function ApprovalsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/approvals");
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [confirmDecision, setConfirmDecision] = useState(null);
  const [busy, setBusy] = useState(false);
  const { Toast, show } = useToast();
  const { t } = useT();

  const allApprovals = data || [];
  const waitingCount = useMemo(() => allApprovals.filter((a) => a.status === "Menunggu").length, [allApprovals]);
  const approvedCount = useMemo(() => allApprovals.filter((a) => a.status === "Disetujui").length, [allApprovals]);

  const filteredApprovals = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allApprovals.filter((a) => {
      if (statusFilter !== "all" && a.status !== statusFilter) return false;
      if (!term) return true;
      return `${a.id || ""} ${a.title || ""} ${a.type || ""} ${a.requester || ""} ${a.customerName || ""}`
        .toLowerCase()
        .includes(term);
    });
  }, [allApprovals, query, statusFilter]);

  async function confirmReview() {
    if (!confirmDecision || busy) return;
    setBusy(true);
    try {
      const { approval, status } = confirmDecision;
      const result = await api(`/api/internal/approvals/${encodeURIComponent(approval.id)}`, {
        method: "PATCH",
        body: { status }
      });
      show(result.report?.message || result.notification?.message || t("approvals.updated", { status: status.toLowerCase() }));
      setConfirmDecision(null);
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
      label: t("approvals.refHeader"),
      render: (row) => (
        <div>
          <strong>{row.id}</strong>
          <small className="cell-sub">{row.type}</small>
        </div>
      )
    },
    {
      key: "title",
      label: t("approvals.titleHeader"),
      render: (row) => (
        <div>
          <strong>{row.title}</strong>
          <small className="cell-sub">{row.description}</small>
        </div>
      )
    },
    {
      key: "requester",
      label: t("approvals.requesterHeader"),
      render: (row) => (
        <div>
          <strong>{row.requester}</strong>
          {row.customerName && <small className="cell-sub">{row.customerName}</small>}
        </div>
      )
    },
    {
      key: "createdAt",
      label: t("approvals.createdHeader"),
      render: (row) => formatWibTimestamp(row.createdAt)
    },
    {
      key: "status",
      label: t("approvals.statusHeader"),
      render: (row) => <IncidentStatusBadge status={row.status} />
    },
    {
      key: "review",
      label: t("approvals.decisionHeader"),
      render: (row) =>
        row.status === "Menunggu" ? (
          <div className="button-row">
            <button
              type="button"
              className="button button-approve"
              onClick={() => setConfirmDecision({ approval: row, status: "Disetujui" })}
            >
              {t("approvals.approve")}
            </button>
            <button
              type="button"
              className="button button-reject"
              onClick={() => setConfirmDecision({ approval: row, status: "Ditolak" })}
            >
              {t("approvals.reject")}
            </button>
          </div>
        ) : (
          <div>
            <strong>{row.reviewer || "—"}</strong>
            {row.reviewedAt && <small className="cell-sub">{formatWibTimestamp(row.reviewedAt)}</small>}
          </div>
        )
    }
  ];

  const fields = [
    { name: "title", label: t("approvals.fieldTitle"), placeholder: t("approvals.fieldTitlePlaceholder") },
    {
      name: "type",
      label: t("approvals.fieldType"),
      type: "select",
      options: ["Operasional", "Akses Data Center", "Pergerakan aset", "Perubahan layanan"].map((value) => ({
        value,
        label: t(`approvals.type_${value}`)
      }))
    },
    {
      name: "description",
      label: t("approvals.fieldDescription"),
      type: "textarea",
      placeholder: t("approvals.fieldDescriptionPlaceholder")
    }
  ];

  return (
    <>
      <PageHeading
        eyebrow={t("approvals.pageEyebrow")}
        title={t("approvals.pageTitle")}
        description={t("approvals.pageDescription")}
        action={
          <Button icon="plus" onClick={() => setCreateOpen(true)}>
            {t("approvals.addApproval")}
          </Button>
        }
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label={t("approvals.statTotal")} value={allApprovals.length} note={t("approvals.statTotalNote")} icon="approval" tone="blue" />
          <StatCard label={t("approvals.statWaiting")} value={waitingCount} note={t("approvals.statWaitingNote")} icon="alert" tone="amber" />
          <StatCard label={t("approvals.statApproved")} value={approvedCount} note={t("approvals.statApprovedNote")} icon="check" tone="green" />
        </div>
      )}

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>{t("approvals.listTitle")}</h2>
            <p>
              {t("approvals.listSummary", { filtered: filteredApprovals.length, total: allApprovals.length })}
            </p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label={t("approvals.filterStatus")}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">{t("approvals.allStatus")}</option>
              <option value="Menunggu">{t("approvals.statusWaiting")}</option>
              <option value="Disetujui">{t("approvals.statusApproved")}</option>
              <option value="Ditolak">{t("approvals.statusRejected")}</option>
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder={t("approvals.searchPlaceholder")} />
          </div>
        </div>
        {error ? (
          <ErrorState title={t("approvals.loadError")} message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={4} columns={columns.length} />
        ) : (
          <DataTable columns={columns} rows={filteredApprovals} empty={t("approvals.empty")} />
        )}
      </section>

      <Toast />

      {createOpen && (
        <FormModal
          title={t("approvals.addApproval")}
          fields={fields}
          onClose={() => setCreateOpen(false)}
          onSubmit={async (values) => {
            await api("/api/internal/approvals", { method: "POST", body: values });
            show(t("approvals.submitted"));
            await reload();
          }}
        />
      )}

      {confirmDecision && (
        <ConfirmDialog
          title={t("approvals.confirmTitle", { action: confirmDecision.status === "Disetujui" ? t("approvals.approveLower") : t("approvals.rejectLower") })}
          message={t("approvals.confirmMessage", { id: confirmDecision.approval.id, title: confirmDecision.approval.title, status: confirmDecision.status })}
          confirmLabel={t("approvals.confirmLabel", { action: confirmDecision.status === "Disetujui" ? t("approvals.approveLower") : t("approvals.rejectLower") })}
          onConfirm={confirmReview}
          onClose={() => setConfirmDecision(null)}
          busy={busy}
        />
      )}
    </>
  );
}
