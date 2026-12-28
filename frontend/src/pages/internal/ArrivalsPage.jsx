import { useMemo, useState } from "react";
import { api } from "../../api.js";
import {
  Button,
  DataTable,
  ErrorState,
  IncidentStatusBadge,
  Modal,
  PageHeading,
  SearchBox,
  StatCard,
  TableSkeleton,
  useToast
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { useT } from "../../i18n.jsx";
import { formatWibTimestamp } from "../../utils/operationalStatus.js";

export default function ArrivalsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/arrivals");
  const [reviewTarget, setReviewTarget] = useState(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const { Toast, show } = useToast();
  const { t } = useT();

  const allArrivals = data || [];
  const waitingCount = useMemo(() => allArrivals.filter((a) => a.status === "Menunggu").length, [allArrivals]);
  const approvedCount = useMemo(() => allArrivals.filter((a) => a.status === "Disetujui").length, [allArrivals]);

  const filteredArrivals = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allArrivals.filter((a) => {
      if (statusFilter !== "all" && a.status !== statusFilter) return false;
      if (!term) return true;
      return `${a.id || ""} ${a.visitorName || ""} ${a.customerName || ""} ${a.location || ""} ${a.purpose || ""}`
        .toLowerCase()
        .includes(term);
    });
  }, [allArrivals, query, statusFilter]);

  async function review(reviewNote) {
    const { arrival, status } = reviewTarget;
    const result = await api(`/api/internal/arrivals/${encodeURIComponent(arrival.id)}`, {
      method: "PATCH",
      body: { status, reviewNote }
    });
    setReviewTarget(null);
    show(result.notification?.message || t("arrivals.updated", { status: status.toLowerCase() }));
    await reload();
  }

  const columns = [
    {
      key: "id",
      label: t("arrivals.refHeader"),
      render: (row) => (
        <div>
          <strong>{row.id}</strong>
          <small className="cell-sub">{row.customerName}</small>
        </div>
      )
    },
    {
      key: "visitorName",
      label: t("arrivals.visitorHeader"),
      render: (row) => (
        <div>
          <strong>{row.visitorName}</strong>
          <small className="cell-sub">{row.visitorCompany}</small>
          <small className="cell-sub">
            {row.visitorEmail} · {row.visitorPhone}
          </small>
          {row.companionNames?.length > 0 && (
            <small className="cell-sub">{t("arrivals.companions", { names: row.companionNames.join(", ") })}</small>
          )}
          <small className="cell-sub">{t("arrivals.requestedBy", { name: row.requesterName })}</small>
        </div>
      )
    },
    {
      key: "visitAt",
      label: t("arrivals.visitHeader"),
      render: (row) => (
        <div>
          {formatWibTimestamp(row.visitAt)}
          <small className="cell-sub">
            {t("arrivals.visitDetail", { hours: row.durationHours, count: row.visitorCount })}
          </small>
        </div>
      )
    },
    {
      key: "purpose",
      label: t("arrivals.purposeHeader"),
      render: (row) => (
        <div>
          <strong>{row.purpose}</strong>
          <small className="cell-sub">{row.location}</small>
          <small className="cell-sub">
            {row.equipment || t("arrivals.noEquipment")}
            {row.notes ? ` · ${row.notes}` : ""}
          </small>
        </div>
      )
    },
    {
      key: "status",
      label: t("arrivals.statusHeader"),
      render: (row) => (
        <div>
          <IncidentStatusBadge status={row.status} />
          {row.reviewNote && <small className="cell-sub">{row.reviewNote}</small>}
          {row.reviewer && <small className="cell-sub">{t("arrivals.reviewedBy", { name: row.reviewer })}</small>}
        </div>
      )
    },
    {
      key: "actions",
      label: t("arrivals.actionHeader"),
      render: (row) =>
        row.status === "Menunggu" ? (
          <div className="button-row">
            <button
              type="button"
              className="button button-approve"
              onClick={() => setReviewTarget({ arrival: row, status: "Disetujui" })}
            >
              {t("arrivals.approve")}
            </button>
            <button
              type="button"
              className="button button-reject"
              onClick={() => setReviewTarget({ arrival: row, status: "Ditolak" })}
            >
              {t("arrivals.reject")}
            </button>
          </div>
        ) : row.status === "Disetujui" ? (
          <Button variant="secondary" onClick={() => setReviewTarget({ arrival: row, status: "Selesai" })}>
            {t("arrivals.markDone")}
          </Button>
        ) : (
          "—"
        )
    }
  ];

  return (
    <>
      <PageHeading
        eyebrow={t("arrivals.pageEyebrow")}
        title={t("arrivals.pageTitle")}
        description={t("arrivals.pageDescription")}
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label={t("arrivals.statTotal")} value={allArrivals.length} note={t("arrivals.statTotalNote")} icon="users" tone="blue" />
          <StatCard label={t("arrivals.statWaiting")} value={waitingCount} note={t("arrivals.statWaitingNote")} icon="alert" tone="amber" />
          <StatCard label={t("arrivals.statApproved")} value={approvedCount} note={t("arrivals.statApprovedNote")} icon="check" tone="green" />
        </div>
      )}

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>{t("arrivals.listTitle")}</h2>
            <p>
              {t("arrivals.listSummary", { filtered: filteredArrivals.length, total: allArrivals.length })}
            </p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label={t("arrivals.filterStatus")}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">{t("arrivals.allStatus")}</option>
              <option value="Menunggu">{t("arrivals.statusWaiting")}</option>
              <option value="Disetujui">{t("arrivals.statusApproved")}</option>
              <option value="Ditolak">{t("arrivals.statusRejected")}</option>
              <option value="Selesai">{t("arrivals.statusDone")}</option>
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder={t("arrivals.searchPlaceholder")} />
          </div>
        </div>
        {error ? (
          <ErrorState title={t("arrivals.loadError")} message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={5} columns={6} />
        ) : (
          <DataTable columns={columns} rows={filteredArrivals} empty={t("arrivals.empty")} />
        )}
      </section>

      <Toast />
      {reviewTarget && <ArrivalReviewDialog target={reviewTarget} onClose={() => setReviewTarget(null)} onSubmit={review} />}
    </>
  );
}

function ArrivalReviewDialog({ target, onClose, onSubmit }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { t } = useT();

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const reviewNote = String(new FormData(event.currentTarget).get("reviewNote") || "");
    try {
      await onSubmit(reviewNote);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t("arrivals.dialogTitle", { status: target.status.toLowerCase() })} onClose={onClose}>
      <form className="modal-form" onSubmit={submit}>
        <p className="arrival-review-summary">
          <strong>{target.arrival.visitorName}</strong> · {target.arrival.customerName}
          <br />
          {formatWibTimestamp(target.arrival.visitAt)} · {target.arrival.location}
        </p>
        <label>
          {t("arrivals.reviewLabel")}
          <textarea
            name="reviewNote"
            rows={3}
            maxLength={500}
            placeholder={t("arrivals.reviewPlaceholder")}
          />
        </label>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("arrivals.cancel")}
          </Button>
          <Button type="submit" variant={target.status === "Ditolak" ? "reject" : "primary"} disabled={busy}>
            {busy ? t("arrivals.saving") : t("arrivals.confirm")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
