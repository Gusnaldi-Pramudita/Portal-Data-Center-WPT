import { useMemo, useState } from "react";
import { api } from "../../api.js";
import { useAuth } from "../../auth.jsx";
import {
  Button,
  DataTable,
  ErrorState,
  InlineNotice,
  Modal,
  PageHeading,
  SearchBox,
  StatCard,
  TableSkeleton,
  useToast
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { useT } from "../../i18n.jsx";

const permissionCatalog = [
  { key: "servers" },
  { key: "requestInventory" },
  { key: "tickets" },
  { key: "requestSmartHands" },
  { key: "invoices" },
  { key: "arrivalRequests" }
];

export default function CustomerStaffPage() {
  const { t } = useT();
  const { user } = useAuth();
  const staffPermissions = permissionCatalog.map(({ key }) => ({
    key,
    label: t(`sp.permission_${key}`)
  }));
  const { data, loading, error, reload } = useResource("/api/customer/staff", user.permissions?.manageStaff === true);
  const [dialogUser, setDialogUser] = useState(undefined);
  const [query, setQuery] = useState("");
  const { Toast, show } = useToast();

  const staffList = data || [];
  const filteredStaff = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return staffList;
    return staffList.filter((s) => `${s.name || ""} ${s.email || ""}`.toLowerCase().includes(term));
  }, [staffList, query]);

  const ownerAllowedCount = staffPermissions.filter(({ key }) => user.permissions?.[key] === true).length;

  const columns = [
    {
      key: "name",
      label: t("sp.staffHeader"),
      render: (staff) => (
        <div>
          <strong>{staff.name}</strong>
          <small className="cell-sub">{staff.email}</small>
        </div>
      )
    },
    {
      key: "permissions",
      label: t("sp.accessHeader"),
      render: (staff) => (
        <span className="permission-summary">
          {staffPermissions.filter(({ key }) => staff.permissions?.[key]).length} {t("sp.modulesAllowed")}
        </span>
      )
    },
    {
      key: "actions",
      label: t("sp.actionHeader"),
      render: (staff) => (
        <Button variant="secondary" onClick={() => setDialogUser(staff)}>
          {t("sp.manageAccess")}
        </Button>
      )
    }
  ];

  async function save(values) {
    const url = values.id
      ? `/api/customer/staff/${encodeURIComponent(values.id)}`
      : "/api/customer/staff";
    const result = await api(url, { method: values.id ? "PATCH" : "POST", body: values });
    setDialogUser(undefined);
    show(result.notification?.message || (values.id ? t("sp.updated") : t("sp.created")));
    await reload();
  }

  return (
    <>
      <PageHeading
        eyebrow={t("sp.pageEyebrow")}
        title={t("sp.pageTitle")}
        description={t("sp.pageDescription")}
        action={
          <Button icon="plus" onClick={() => setDialogUser(null)}>
            {t("sp.addStaff")}
          </Button>
        }
      />

      {!loading && !error && (
        <div className="stats-grid">
          <StatCard label={t("sp.statTotal")} value={staffList.length} note={t("sp.statTotalNote")} icon="users" tone="blue" />
          <StatCard label={t("sp.statLimit")} value={t("sp.moduleCount", { count: ownerAllowedCount })} note={t("sp.statLimitNote")} icon="check" tone="green" />
        </div>
      )}

      <div style={{ marginBottom: "16px" }}>
        <InlineNotice>{t("sp.notice")}</InlineNotice>
      </div>

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>{t("sp.listTitle")}</h2>
            <p>
              {t("sp.listSummary", { filtered: filteredStaff.length, total: staffList.length })}
            </p>
          </div>
          <SearchBox value={query} onChange={setQuery} placeholder={t("sp.searchPlaceholder")} />
        </div>

        {error ? (
          <ErrorState title={t("sp.loadError")} message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={4} columns={3} />
        ) : (
          <DataTable
            columns={columns}
            rows={filteredStaff}
            empty={t("sp.empty")}
          />
        )}
      </section>

      <Toast />
      {dialogUser !== undefined && (
        <StaffDialog
          user={dialogUser}
          ownerPermissions={user.permissions || {}}
          onClose={() => setDialogUser(undefined)}
          onSave={save}
        />
      )}
    </>
  );
}

function StaffDialog({ user, ownerPermissions, onClose, onSave }) {
  const { t } = useT();
  const isEditing = Boolean(user);
  const [permissions, setPermissions] = useState(() =>
    Object.fromEntries(staffPermissions.map(({ key }) => [key, Boolean(user?.permissions?.[key])]))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const values = {
      name: String(form.get("name") || ""),
      permissions,
      ...(!isEditing ? { email: String(form.get("email") || ""), password: String(form.get("password") || "") } : {})
    };
    if (user) values.id = user.id;
    const password = String(form.get("password") || "");
    if (isEditing && password) values.password = password;
    try {
      await onSave(values);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={isEditing ? t("sp.manageTitle") : t("sp.createTitle")} onClose={onClose}>
      <form className="modal-form" onSubmit={submit}>
        <label>
          {t("sp.fullName")}
          <input name="name" defaultValue={user?.name || ""} autoComplete="name" maxLength={100} required />
        </label>
        <label>
          {t("sp.loginEmail")}
          <input
            name="email"
            type="email"
            defaultValue={user?.email || ""}
            autoComplete="email"
            readOnly={isEditing}
            required
          />
        </label>
        {isEditing && (
          <p className="user-dialog-note">{t("sp.emailLocked")}</p>
        )}
        <fieldset className="permission-fieldset">
          <legend>{t("sp.accountPermissions")}</legend>
          <p>{t("sp.permissionHint")}</p>
          {staffPermissions.map(({ key, label }) => (
            <label className="permission-option" key={key}>
              <input
                type="checkbox"
                checked={permissions[key]}
                disabled={ownerPermissions[key] !== true}
                onChange={(event) =>
                  setPermissions((current) => ({ ...current, [key]: event.target.checked }))
                }
              />
              <span>
                <strong>{label}</strong>
                {ownerPermissions[key] !== true && <small>{t("sp.notAllowedOwner")}</small>}
              </span>
            </label>
          ))}
        </fieldset>
        <label>
          {isEditing ? t("sp.resetPassword") : t("sp.tempPassword")}
          <input
            name="password"
            type="password"
            minLength={8}
            maxLength={128}
            required={!isEditing}
            autoComplete="new-password"
            placeholder={isEditing ? t("sp.passwordEmpty") : t("sp.passwordLength")}
          />
        </label>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
        <div className="modal-actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("sp.cancel")}
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? t("sp.saving") : isEditing ? t("sp.saveChanges") : t("sp.createAccount")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
