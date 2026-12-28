import { Link } from "react-router-dom";
import { InlineNotice, PageHeading, TableSkeleton } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { useT } from "../../i18n.jsx";
import BillingMvpPage from "./BillingMvpPage.jsx";

export default function BillingPage() {
  const { t } = useT();
  const { data, loading, error } = useResource("/api/internal/billing/status");

  if (loading) {
    return (
      <PageHeading
        eyebrow={t("billing.pageEyebrow")}
        title={t("billing.pageTitle")}
        description={t("billing.loading")}
        action={<TableSkeleton rows={2} columns={3} />}
      />
    );
  }

  if (error || !data?.configured) {
    return (
      <>
        <PageHeading
          eyebrow={t("billing.pageEyebrow")}
          title={t("billing.pageTitle")}
          description={t("billing.unavailableDescription")}
          action={<Link className="button button-secondary" to="/admin">{t("billing.back")}</Link>}
        />
        <div style={{ marginTop: 16 }}>
          <InlineNotice>{t("billing.notice")}</InlineNotice>
        </div>
      </>
    );
  }

  return <BillingMvpPage />;
}