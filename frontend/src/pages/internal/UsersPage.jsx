import { useMemo, useState } from "react";
import { api } from "../../api.js";
import {
  Button,
  ConfirmDialog,
  DataTable,
  ErrorState,
  Modal,
  PageHeading,
  SearchBox,
  StatCard,
  StatusBadge,
  TableSkeleton,
  useToast
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";
import { useT } from "../../i18n.jsx";

const permissionKeys = [
  "servers",
  "requestInventory",
  "tickets",
  "requestSmartHands",
  "invoices",
  "arrivalRequests",
  "manageStaff"
];

function permissionOptions(t) {
  return [
    { key: "servers", title: t("u.permissionServers"), description: t("u.permissionServersDescription") },
    { key: "requestInventory", title: t("u.permissionInventory"), description: t("u.permissionInventoryDescription") },
    { key: "tickets", title: t("u.permissionTickets"), description: t("u.permissionTicketsDescription") },
    { key: "requestSmartHands", title: t("u.permissionSmartHands"), description: t("u.permissionSmartHandsDescription") },
    { key: "invoices", title: t("u.permissionInvoices"), description: t("u.permissionInvoicesDescription") },
    { key: "arrivalRequests", title: t("u.permissionArrivals"), description: t("u.permissionArrivalsDescription") },
    { key: "manageStaff", title: t("u.permissionManageStaff"), description: t("u.permissionManageStaffDescription") }
  ];
}

function defaultPermissionsFor(t) {
  return Object.fromEntries(permissionKeys.map((key) => [key, true]));
}

function formatAccountStatus(user, t) {
  if (user.accountStatus === "pending") return t("u.statusPending");
  if (user.accountStatus === "rejected") return t("u.statusRejected");
  return t("u.statusActive");
}

function formatUserDate(value) {
  return value ? new Date(value).toLocaleDateString(document.documentElement.lang === "en" ? "en-GB" : "id-ID") : "—";
}

export default function UsersPage() {
  const { t } = useT();
  const { data, loading, error, reload } = useResource("/api/internal/users");
  const [dialogUser, setDialogUser] = useState(undefined);
  const [detailUser, setDetailUser] = useState(null);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const { Toast, show } = useToast();

  const allUsers = data || [];
  const pendingUsers = useMemo(
    () => allUsers.filter((user) => user.role === "client" && user.accountType === "primary" && user.accountStatus === "pending"),
    [allUsers]
  );

  const customerAdminCount = useMemo(
    () => allUsers.filter((u) => u.role === "client" && u.accountType !== "staff").length,
    [allUsers]
  );
  const staffCount = useMemo(
    () => allUsers.filter((u) => u.role === "client" && u.accountType === "staff").length,
    [allUsers]
  );
  const adminCount = useMemo(() => allUsers.filter((u) => u.role === "admin").length, [allUsers]);

  const filteredUsers = useMemo(() => {
    const term = query.trim().toLowerCase();
    return allUsers.filter((user) => {
      if (roleFilter === "admin" && user.role !== "admin") return false;
      if (roleFilter === "customer" && (user.role !== "client" || user.accountType === "staff")) return false;
      if (roleFilter === "staff" && (user.role !== "client" || user.accountType !== "staff")) return false;

      const effectiveStatus = user.accountStatus || "active";
      if (statusFilter !== "all" && effectiveStatus !== statusFilter) return false;

      if (!term) return true;
      return `${user.name || ""} ${user.email || ""} ${user.company || ""} ${user.customerName || ""}`
        .toLowerCase()
        .includes(term);
    });
  }, [allUsers, query, roleFilter, statusFilter]);

  const columns = [
    {
      key: "name",
      label: "PENGGUNA",
      render: (user) => (
        <div>
          <strong>{user.name}</strong>
          {user.company && <small className="cell-sub">{user.company}</small>}
          <small className="cell-sub">{user.email}</small>
        </div>
      )
    },
    {
      key: "role",
      label: "AKSES",
      render: (user) =>
        user.role === "admin" ? (
          "Admin WPT"
        ) : user.accountType === "staff" ? (
          <div>
            <strong>Staff customer</strong>
            <small className="cell-sub">{user.customerName || "Akun perusahaan"}</small>
          </div>
        ) : (
          "Customer admin"
        )
    },
    {
      key: "permissions",
      label: "IZIN CUSTOMER",
      render: (user) =>
        user.role === "client" ? (
          <span className="permission-summary">
            {permissionOptions(t).filter(({ key }) => user.permissions?.[key]).length} {t("u.modulesActive")}
          </span>
        ) : (
          t("u.allInternalModules")
        )
    },
    {
      key: "status",
      label: "STATUS",
      render: (user) => <StatusBadge value={formatAccountStatus(user, t)} />
    },
    {
      key: "actions",
      label: "AKSI",
      render: (user) => (
        <div className="button-row">
          <Button variant="secondary" onClick={() => setDetailUser(user)}>
            Detail
          </Button>
          <Button variant="secondary" onClick={() => setDialogUser(user)}>
            {user.accountStatus === "pending" ? "Tinjau" : "Kelola"}
          </Button>
        </div>
      )
    }
  ];

  const pendingColumns = [
    {
      key: "name",
      label: t("u.pendingHeader"),
      render: (user) => (
        <div>
          <strong>{user.name}</strong>
          <small className="cell-sub">{user.email}</small>
        </div>
      )
    },
    { key: "company", label: t("u.companyHeader") },
    {
      key: "requestedAt",
      label: t("u.requestedHeader"),
      render: (user) => formatUserDate(user.requestedAt)
    },
    {
      key: "actions",
      label: "",
      render: (user) => <Button onClick={() => setDialogUser(user)}>{t("u.reviewRequest")}</Button>
    }
  ];

  async function saveUser(values) {
    const endpoint = values.id
      ? `/api/internal/users/${encodeURIComponent(values.id)}`
      : "/api/internal/users";
    const result = await api(endpoint, { method: values.id ? "PATCH" : "POST", body: values });
    setDialogUser(undefined);
    show(
      result.notification?.message ||
        (values.accountStatus === "active"
          ? t("u.approved")
          : values.accountStatus === "rejected"
            ? t("u.rejected")
            : values.id
              ? t("u.updated")
              : t("u.created"))
    );
    await reload();
  }

  return (
    <>
      <PageHeading
        eyebrow="INTERNAL / ACCESS CONTROL"
        title={t("u.title")}
        description={t("u.description")}
        action={
          <Button icon="plus" onClick={() => setDialogUser(null)}>
            {t("u.addUser")}
          </Button>
        }
      />

      <div className="stats-grid">
        <StatCard label={t("u.totalAccounts")} value={allUsers.length} note={t("u.allAccounts")} icon="users" tone="blue" />
        <StatCard label={t("u.customerAdmin")} value={customerAdminCount} note={t("u.primaryAccount")} icon="grid" tone="green" />
        <StatCard label={t("u.staffCustomer")} value={staffCount} note={t("u.staffDelegation")} icon="users" tone="slate" />
        <StatCard
          label={t("u.pendingReview")}
          value={pendingUsers.length}
          note={`${adminCount} ${t("u.internalAdmins")}`}
          icon="approval"
          tone="amber"
        />
      </div>

      {pendingUsers.length > 0 && (
        <section className="panel pending-users-panel" style={{ marginBottom: "16px" }}>
          <div className="table-toolbar">
            <div>
              <h2>{t("u.pendingTitle")}</h2>
              <p>{t("u.pendingSummary", { count: pendingUsers.length })}</p>
            </div>
          </div>
          <DataTable columns={pendingColumns} rows={pendingUsers} />
        </section>
      )}

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>{t("u.listTitle")}</h2>
            <p>{t("u.listSummary", { filtered: filteredUsers.length, total: allUsers.length })}</p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label={t("u.filterRole")}
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="all">{t("u.allRoles")}</option>
              <option value="customer">{t("u.customerAdmin")}</option>
              <option value="staff">{t("u.staffCustomer")}</option>
              <option value="admin">{t("u.adminWpt")}</option>
            </select>
            <select
              className="table-select"
              aria-label={t("u.filterStatus")}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">{t("u.allStatuses")}</option>
              <option value="active">{t("u.statusActive")}</option>
              <option value="pending">{t("u.statusPending")}</option>
              <option value="rejected">{t("u.statusRejected")}</option>
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder={t("u.searchPlaceholder")} />
          </div>
        </div>
        {error ? (
          <ErrorState title={t("u.loadError")} message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={5} columns={columns.length} />
        ) : (
          <DataTable columns={columns} rows={filteredUsers} empty={t("u.empty")} />
        )}
      </section>

      <Toast />

      {detailUser && (
        <Modal title={`${t("u.detailTitle")} — ${detailUser.name}`} onClose={() => setDetailUser(null)}>
                  <div className="detail-stack">
                    <div className="detail-header-row">
                      <div>
                        <strong>{detailUser.company || detailUser.customerName || t("u.internalWpt")}</strong>
                        <div className="cell-sub">{detailUser.email}</div>
                      </div>
                      <StatusBadge value={formatAccountStatus(detailUser, t)} />
                    </div>
                    <dl className="detail-kv-grid">
                      <div>
                        <dt>{t("u.portalRole")}</dt>
                        <dd>
                          {detailUser.role === "admin"
                            ? t("u.adminWpt")
                            : detailUser.accountType === "staff"
                              ? t("u.staffCustomer")
                              : t("u.customerAdmin")}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("u.requestedHeader")}</dt>
                        <dd>{formatUserDate(detailUser.requestedAt)}</dd>
                      </div>
                    </dl>
                    {detailUser.role === "client" && (
                      <div>
                        <strong style={{ display: "block", marginBottom: "8px", color: "var(--color-ink)" }}>
                          {t("u.activeModules")}
                        </strong>
                        <div className="tag-list">
                          {permissionOptions(t)
                            .filter(({ key }) => detailUser.permissions?.[key])
                            .map(({ key, title }) => (
                              <span key={key}>{title}</span>
                            ))}
                          {permissionOptions(t).every(({ key }) => !detailUser.permissions?.[key]) && (
                            <span>{t("u.noActiveModules")}</span>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="modal-actions">
                      <Button type="button" variant="secondary" onClick={() => setDetailUser(null)}>
                        {t("u.close")}
                      </Button>
                      <Button
                        type="button"
                        onClick={() => {
                          const target = detailUser;
                          setDetailUser(null);
                          setDialogUser(target);
                        }}
                      >
                        {t("u.manageAccount")}
                      </Button>
                    </div>
                  </div>
                </Modal>
      )}

      {dialogUser !== undefined && (
        <UserDialog user={dialogUser} onClose={() => setDialogUser(undefined)} onSave={saveUser} />
      )}
    </>
  );
}

function UserDialog({ user, onClose, onSave }) {
  const { t } = useT();
  const isEditing = Boolean(user);
  const isPending = user?.accountStatus === "pending";
  const [role, setRole] = useState(user?.role || "client");
  const [permissions, setPermissions] = useState({ ...defaultPermissionsFor(t), ...user?.permissions });
  const [confirmReject, setConfirmReject] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setError("");
    const form = new FormData(event.currentTarget);
    const values = {
      name: String(form.get("name") || ""),
      email: String(form.get("email") || ""),
      role,
      ...(role === "client" ? { company: String(form.get("company") || ""), permissions } : {}),
      ...(isPending ? { accountStatus: "active" } : {})
    };
    if (isPending && !Object.values(permissions).some(Boolean)) {
      setError("Pilih setidaknya satu izin sebelum menyetujui akun customer.");
      return;
    }
    setBusy(true);
    const password = String(form.get("password") || "");
    if (password) values.password = password;
    if (user) values.id = user.id;
    try {
      await onSave(values);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function rejectApplication() {
    setBusy(true);
    setError("");
    try {
      await onSave({
        id: user.id,
        name: user.name,
        email: user.email,
        company: user.company || "",
        role: "client",
        permissions,
        accountStatus: "rejected"
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
      setConfirmReject(false);
    }
  }

  return (
    <>
      <Modal title={isEditing ? t("u.manageTitle") : t("u.createTitle")} onClose={onClose}>
        <form className="modal-form" onSubmit={submit}>
          {isPending && (
            <div className="notice notice-info">
              {t("u.pendingNotice")}
            </div>
          )}
          <label>
            {t("u.fullName")}
            <input name="name" defaultValue={user?.name || ""} autoComplete="name" required />
          </label>
          <label>
            {isEditing ? t("u.emailFixed") : t("u.email")}
            <input
              name="email"
              type="email"
              defaultValue={user?.email || ""}
              autoComplete="email"
              readOnly={isEditing}
              required
            />
          </label>
          {isEditing && <p className="user-dialog-note">{t("u.emailLocked")}</p>}
          {isPending ? (
            <label>
              {t("u.accountType")}
              <input value={t("u.customer")} readOnly />
            </label>
          ) : (
            <label>
              {t("u.accountType")}
              <select value={role} onChange={(event) => setRole(event.target.value)}>
                <option value="client">{t("u.customer")}</option>
                <option value="admin">{t("u.adminWpt")}</option>
              </select>
            </label>
          )}
          {role === "client" && (
            <label>
              {t("u.companyName")}
              <input
                name="company"
                defaultValue={user?.company || ""}
                maxLength={160}
                required={!isPending && (!isEditing || user?.role !== "client")}
              />
            </label>
          )}
          {role === "client" && (
            <fieldset className="permission-fieldset">
              <legend>{t("u.customerPermissions")}</legend>
              <p>{t("u.accessHint")}</p>
              {permissionOptions(t).map(({ key, title, description }) => (
                <label className="permission-option" key={key}>
                  <input
                    type="checkbox"
                    checked={Boolean(permissions[key])}
                    onChange={(event) =>
                      setPermissions((current) => ({ ...current, [key]: event.target.checked }))
                    }
                  />
                  <span>
                    <strong>{title}</strong>
                    <small>{description}</small>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <label>
            {isEditing ? t("u.changePassword") : t("u.tempPassword")}
            <input
              name="password"
              type="password"
              minLength={8}
              maxLength={128}
              required={!isEditing}
              autoComplete="new-password"
              placeholder={isEditing ? t("u.passwordEmpty") : t("u.passwordLength")}
            />
          </label>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <div className="modal-actions">
            <Button type="button" variant="secondary" onClick={onClose}>
              {t("u.cancel")}
            </Button>
            {isPending && (
              <Button type="button" variant="reject" onClick={() => setConfirmReject(true)} disabled={busy}>
                {t("u.rejectRequest")}
              </Button>
            )}
            <Button type="submit" disabled={busy}>
              {busy ? t("u.saving") : isPending ? t("u.approveActivate") : isEditing ? t("u.saveChanges") : t("u.createAccount")}
            </Button>
          </div>
        </form>
      </Modal>
      {confirmReject && (
        <ConfirmDialog
          title={t("u.rejectTitle")}
          message={`${t("u.rejectMessage", { name: user?.name, email: user?.email })}`}
          confirmLabel={t("u.rejectConfirm")}
          onConfirm={rejectApplication}
          onClose={() => setConfirmReject(false)}
          busy={busy}
        />
      )}
    </>
  );
}
