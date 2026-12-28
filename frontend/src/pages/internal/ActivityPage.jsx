import { useMemo, useState } from "react";
import {
  EmptyState,
  ErrorState,
  InlineNotice,
  PageHeading,
  SearchBox,
  StatusBadge,
  TableSkeleton
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { useT } from "../../i18n.jsx";
import { formatWibTimestamp } from "../../utils/operationalStatus.js";

export default function ActivityPage() {
  const { t, language } = useT();
  const { data, loading, error, reload } = useResource("/api/internal/activity");
  const [query, setQuery] = useState("");

  const allEvents = data || [];
  const filteredEvents = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return allEvents;
    return allEvents.filter((event) =>
      `${event.action || ""} ${event.detail || ""} ${event.actor || ""}`.toLowerCase().includes(term)
    );
  }, [allEvents, query]);

  const translateEvent = (event) => {
    if (language !== "en") return event;
    const actions = { "Pengguna masuk": "User sign-in" };
    const details = { "Sesi portal dimulai": "Portal session started" };
    return {
      ...event,
      action: actions[event.action] || event.action,
      detail: details[event.detail] || event.detail
    };
  };

  return (
    <>
      <PageHeading
        eyebrow={t("activity.pageEyebrow")}
        title={t("activity.pageTitle")}
        description={t("activity.pageDescription")}
      />
      <div style={{ marginBottom: "16px" }}>
        <InlineNotice>{t("activity.notice")}</InlineNotice>
      </div>
      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>{t("activity.listTitle")}</h2>
            <p>
              {t("activity.listSummary", { filtered: filteredEvents.length, total: allEvents.length })}
            </p>
          </div>
          <SearchBox value={query} onChange={setQuery} placeholder={t("activity.searchPlaceholder")} />
        </div>
        {error ? (
          <ErrorState title={t("activity.loadError")} message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={5} columns={4} />
        ) : filteredEvents.length ? (
          <div className="audit-list">
            {filteredEvents.map((event) => (
              <article className="audit-row" key={event.id}>
                <span className="audit-marker" />
                <div>
                  <strong>{translateEvent(event).action}</strong>
                  <small>{translateEvent(event).detail}</small>
                </div>
                <span>{event.actor}</span>
                <time>{formatWibTimestamp(event.createdAt)}</time>
                <StatusBadge value={t("activity.recorded")} />
              </article>
            ))}
          </div>
        ) : (
          <EmptyState title={t("activity.empty")} icon="activity" />
        )}
      </section>
    </>
  );
}
