import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../api.js";
import { useAuth } from "../../auth.jsx";
import {
  Button,
  ConfirmDialog,
  Icon,
  InlineNotice,
  PageHeading,
  StatCard,
  StatusBadge,
  useToast
} from "../../components/ui/index.jsx";
import { useT } from "../../i18n.jsx";

export default function AccountProfilePage() {
  const { user, logout } = useAuth();
  const { t } = useT();
  const navigate = useNavigate();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const { Toast, show } = useToast();

  if (!user) return null;

  const isInternal = user.role === "admin";
  const isStaff = user.role === "client" && user.accountType === "staff";
  const moduleLabels = [
    { key: "servers", label: t("ap.moduleServers") },
    { key: "requestInventory", label: t("ap.moduleInventory") },
    { key: "tickets", label: t("ap.moduleTickets") },
    { key: "requestSmartHands", label: t("ap.moduleSmartHands") },
    { key: "invoices", label: t("ap.moduleInvoices") },
    { key: "arrivalRequests", label: t("ap.moduleArrivals") },
    { key: "manageStaff", label: t("ap.moduleManageStaff") }
  ];
  const activeModules = isInternal
    ? moduleLabels.length
    : moduleLabels.filter(({ key }) => user.permissions?.[key] === true).length;

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await api("/api/auth/logout", { method: "POST" });
      logout();
      navigate("/", { replace: true });
    } catch (err) {
      show(err.message || t("ap.saveError"));
      setSigningOut(false);
      setConfirmLogout(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow={isInternal ? "INTERNAL / ACCOUNT & PROFILE" : "CUSTOMER / ACCOUNT & PROFILE"}
        title={t("ap.title")}
        description={t("ap.description")}
        action={
          <Button type="button" variant="secondary" icon="logout" onClick={() => setConfirmLogout(true)}>
            {t("ap.signOut")}
          </Button>
        }
      />

      <div className="stats-grid">
        <StatCard
          label={t("ap.roleLabel")}
          value={isInternal ? t("ap.roleAdmin") : isStaff ? t("ap.roleStaff") : t("ap.roleCustomerAdmin")}
          note={isInternal ? t("ap.fullAccess") : user.company || user.customerName || t("ap.companyAccount")}
          icon="users"
          tone="blue"
        />
        <StatCard
          label={t("ap.modulesLabel")}
          value={t("ap.moduleCount", { count: activeModules })}
          note={isInternal ? t("ap.allModules") : t("ap.perAdminSetting")}
          icon="checkCircle"
          tone="green"
        />
        <StatCard
          label={t("ap.sessionLabel")}
          value={t("ap.active")}
          note={t("ap.sessionNote")}
          icon="activity"
          tone="green"
        />
      </div>

      <div className="settings-grid">
        <section className="panel settings-panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">{t("ap.identityKicker")}</span>
              <h2>{t("ap.userInfo")}</h2>
            </div>
            <StatusBadge value={t("ap.active")} />
          </div>
          <dl className="settings-details">
            <div>
              <dt>{t("ap.displayName")}</dt>
              <dd>{user.name}</dd>
            </div>
            <div>
              <dt>{t("ap.loginEmail")}</dt>
              <dd>{user.email}</dd>
            </div>
            <div>
              <dt>{t("ap.portalRole")}</dt>
              <dd>{isInternal ? t("ap.roleAdmin") : isStaff ? t("ap.roleStaff") : t("ap.roleCustomerAdmin")}</dd>
            </div>
            {!isInternal && (
              <div>
                <dt>{t("ap.company")}</dt>
                <dd>{user.company || user.customerName || "—"}</dd>
              </div>
            )}
          </dl>
          <div style={{ padding: "0 16px 16px" }}>
            <InlineNotice>
              {t("ap.identityNoticePrefix")}{" "}
              {isInternal ? (
                <Link className="text-link" to="/admin/users">
                  {t("ap.usersLink")}
                </Link>
              ) : isStaff ? (
                t("ap.staffContact")
              ) : (
                t("ap.adminContact")
              )}
              .
            </InlineNotice>
          </div>
        </section>

        <section className="panel settings-panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">{t("ap.authorizationKicker")}</span>
              <h2>{t("ap.moduleAccess")}</h2>
            </div>
          </div>
          <div style={{ padding: "0 16px 16px" }}>
            {isInternal ? (
              <InlineNotice>{t("ap.internalFullAccess")}</InlineNotice>
            ) : (
              <div className="stack-list" style={{ padding: 0 }}>
                {moduleLabels.map(({ key, label }) => {
                  const allowed = user.permissions?.[key] === true;
                  return (
                    <div className="list-row" key={key}>
                      <Icon name={allowed ? "checkCircle" : "xCircle"} size={16} />
                      <div className="list-row-copy">
                        <strong>{label}</strong>
                        <small>{allowed ? t("ap.allowed") : t("ap.notEnabled")}</small>
                      </div>
                      <StatusBadge value={allowed ? t("ap.active") : t("ap.cancelled")} />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      {confirmLogout && (
        <ConfirmDialog
          title={t("ap.logoutTitle")}
          message={t("ap.logoutMessage")}
          confirmLabel={t("ap.logoutConfirm")}
          onConfirm={handleLogout}
          onClose={() => setConfirmLogout(false)}
          busy={signingOut}
        />
      )}

      <Toast />
    </>
  );
}