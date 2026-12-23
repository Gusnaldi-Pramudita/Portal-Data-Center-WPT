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

const permissionOptions = [
  { key: "servers", title: "Lihat server", description: "Daftar dan detail perangkat milik customer." },
  { key: "requestInventory", title: "Inventaris & request barang", description: "Lihat audit barang dan ajukan pergerakan masuk/keluar untuk persetujuan WPT." },
  { key: "tickets", title: "Lihat riwayat Smart Hands", description: "Status dan riwayat permintaan layanan." },
  { key: "requestSmartHands", title: "Ajukan Smart Hands", description: "Membuat request operasional baru." },
  { key: "invoices", title: "Lihat invoice", description: "Daftar tagihan dan unduhan PDF." },
  { key: "arrivalRequests", title: "Ajukan kedatangan", description: "Membuat dan memantau permintaan kunjungan ke Data Center." },
  { key: "manageStaff", title: "Kelola akun staff", description: "Customer admin dapat membuat staff dengan izin yang lebih terbatas." }
];

const defaultPermissions = Object.fromEntries(permissionOptions.map(({ key }) => [key, true]));

function formatAccountStatus(user) {
  if (user.accountStatus === "pending") return "Menunggu persetujuan";
  if (user.accountStatus === "rejected") return "Ditolak";
  return "Aktif";
}

export default function UsersPage() {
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
            {permissionOptions.filter(({ key }) => user.permissions?.[key]).length} dari {permissionOptions.length} modul aktif
          </span>
        ) : (
          "Seluruh modul internal"
        )
    },
    {
      key: "status",
      label: "STATUS",
      render: (user) => <StatusBadge value={formatAccountStatus(user)} />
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
      label: "PEMOHON",
      render: (user) => (
        <div>
          <strong>{user.name}</strong>
          <small className="cell-sub">{user.email}</small>
        </div>
      )
    },
    { key: "company", label: "PERUSAHAAN" },
    {
      key: "requestedAt",
      label: "TANGGAL DAFTAR",
      render: (user) => (user.requestedAt ? new Date(user.requestedAt).toLocaleDateString("id-ID") : "—")
    },
    {
      key: "actions",
      label: "",
      render: (user) => <Button onClick={() => setDialogUser(user)}>Tinjau permohonan</Button>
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
          ? "Akun customer disetujui dan kini dapat masuk."
          : values.accountStatus === "rejected"
            ? "Permohonan akun ditolak."
            : values.id
              ? "Akun dan izin berhasil diperbarui."
              : "Akun berhasil dibuat.")
    );
    await reload();
  }

  return (
    <>
      <PageHeading
        eyebrow="INTERNAL / ACCESS CONTROL"
        title="Pengguna & akses"
        description="Kelola akun tim WPT, customer perusahaan, persetujuan pendaftaran, dan hak akses modul."
        action={
          <Button icon="plus" onClick={() => setDialogUser(null)}>
            Tambah pengguna
          </Button>
        }
      />

      <div className="stats-grid">
        <StatCard label="Total akun" value={allUsers.length} note="Seluruh akun terdaftar" icon="users" tone="blue" />
        <StatCard label="Customer admin" value={customerAdminCount} note="Akun perusahaan utama" icon="grid" tone="green" />
        <StatCard label="Staff customer" value={staffCount} note="Akun delegasi customer" icon="users" tone="slate" />
        <StatCard
          label="Menunggu tinjauan"
          value={pendingUsers.length}
          note={`${adminCount} admin internal WPT`}
          icon="approval"
          tone="amber"
        />
      </div>

      {pendingUsers.length > 0 && (
        <section className="panel pending-users-panel" style={{ marginBottom: "16px" }}>
          <div className="table-toolbar">
            <div>
              <h2>Permohonan customer baru</h2>
              <p>{pendingUsers.length} pendaftaran menunggu pemeriksaan dan pengaturan izin modul.</p>
            </div>
          </div>
          <DataTable columns={pendingColumns} rows={pendingUsers} />
        </section>
      )}

      <section className="panel">
        <div className="table-toolbar" style={{ flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h2>Direktori pengguna & customer</h2>
            <p>
              Menampilkan {filteredUsers.length} dari {allUsers.length} akun terdaftar.
            </p>
          </div>
          <div className="toolbar-controls">
            <select
              className="table-select"
              aria-label="Filter jenis akun"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="all">Semua peran</option>
              <option value="customer">Customer admin</option>
              <option value="staff">Staff customer</option>
              <option value="admin">Admin WPT</option>
            </select>
            <select
              className="table-select"
              aria-label="Filter status akun"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">Semua status</option>
              <option value="active">Aktif</option>
              <option value="pending">Menunggu</option>
              <option value="rejected">Ditolak</option>
            </select>
            <SearchBox value={query} onChange={setQuery} placeholder="Cari nama, email, perusahaan..." />
          </div>
        </div>
        {error ? (
          <ErrorState title="Gagal memuat daftar pengguna" message={error} onRetry={reload} />
        ) : loading ? (
          <TableSkeleton rows={5} columns={columns.length} />
        ) : (
          <DataTable columns={columns} rows={filteredUsers} empty="Tidak ada akun yang cocok dengan filter pencarian." />
        )}
      </section>

      <Toast />

      {detailUser && (
        <Modal title={`Detail Akun — ${detailUser.name}`} onClose={() => setDetailUser(null)}>
          <div className="detail-stack">
            <div className="detail-header-row">
              <div>
                <strong>{detailUser.company || detailUser.customerName || "Internal WPT"}</strong>
                <div className="cell-sub">{detailUser.email}</div>
              </div>
              <StatusBadge value={formatAccountStatus(detailUser)} />
            </div>
            <dl className="detail-kv-grid">
              <div>
                <dt>Peran Portal</dt>
                <dd>
                  {detailUser.role === "admin"
                    ? "Admin WPT"
                    : detailUser.accountType === "staff"
                      ? "Staff customer"
                      : "Customer admin"}
                </dd>
              </div>
              <div>
                <dt>Tanggal Daftar</dt>
                <dd>{detailUser.requestedAt ? new Date(detailUser.requestedAt).toLocaleDateString("id-ID") : "—"}</dd>
              </div>
            </dl>
            {detailUser.role === "client" && (
              <div>
                <strong style={{ display: "block", marginBottom: "8px", color: "var(--color-ink)" }}>
                  Izin Modul Aktif
                </strong>
                <div className="tag-list">
                  {permissionOptions
                    .filter(({ key }) => detailUser.permissions?.[key])
                    .map(({ key, title }) => (
                      <span key={key}>{title}</span>
                    ))}
                  {permissionOptions.every(({ key }) => !detailUser.permissions?.[key]) && (
                    <span>Tidak ada modul aktif</span>
                  )}
                </div>
              </div>
            )}
            <div className="modal-actions">
              <Button type="button" variant="secondary" onClick={() => setDetailUser(null)}>
                Tutup
              </Button>
              <Button
                type="button"
                onClick={() => {
                  const target = detailUser;
                  setDetailUser(null);
                  setDialogUser(target);
                }}
              >
                Kelola akun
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
  const isEditing = Boolean(user);
  const isPending = user?.accountStatus === "pending";
  const [role, setRole] = useState(user?.role || "client");
  const [permissions, setPermissions] = useState({ ...defaultPermissions, ...user?.permissions });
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
      <Modal title={isEditing ? "Kelola akun" : "Buat akun baru"} onClose={onClose}>
        <form className="modal-form" onSubmit={submit}>
          {isPending && (
            <div className="notice notice-info">
              Tinjau data pendaftar, pilih izin customer, lalu setujui atau tolak permohonan.
            </div>
          )}
          <label>
            Nama lengkap
            <input name="name" defaultValue={user?.name || ""} autoComplete="name" required />
          </label>
          <label>
            {isEditing ? "Email akun (tetap)" : "Email"}
            <input
              name="email"
              type="email"
              defaultValue={user?.email || ""}
              autoComplete="email"
              readOnly={isEditing}
              required
            />
          </label>
          {isEditing && <p className="user-dialog-note">Email login tidak dapat diubah setelah akun dibuat.</p>}
          {isPending ? (
            <label>
              Jenis akun
              <input value="Customer" readOnly />
            </label>
          ) : (
            <label>
              Jenis akun
              <select value={role} onChange={(event) => setRole(event.target.value)}>
                <option value="client">Customer</option>
                <option value="admin">Admin WPT</option>
              </select>
            </label>
          )}
          {role === "client" && (
            <label>
              Nama perusahaan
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
              <legend>Izin customer</legend>
              <p>Akses API customer mengikuti pilihan di bawah ini.</p>
              {permissionOptions.map(({ key, title, description }) => (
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
            {isEditing ? "Ganti kata sandi (opsional)" : "Kata sandi sementara"}
            <input
              name="password"
              type="password"
              minLength={8}
              maxLength={128}
              required={!isEditing}
              autoComplete="new-password"
              placeholder={isEditing ? "Kosongkan jika tidak diubah" : "8-128 karakter"}
            />
          </label>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <div className="modal-actions">
            <Button type="button" variant="secondary" onClick={onClose}>
              Batal
            </Button>
            {isPending && (
              <Button type="button" variant="reject" onClick={() => setConfirmReject(true)} disabled={busy}>
                Tolak permohonan
              </Button>
            )}
            <Button type="submit" disabled={busy}>
              {busy ? "Menyimpan..." : isPending ? "Setujui & aktifkan" : isEditing ? "Simpan perubahan" : "Buat akun"}
            </Button>
          </div>
        </form>
      </Modal>
      {confirmReject && (
        <ConfirmDialog
          title="Tolak permohonan akun customer?"
          message={`Permohonan atas nama ${user?.name} (${user?.email}) akan ditandai ditolak dan tidak dapat login ke portal.`}
          confirmLabel="Ya, tolak permohonan"
          onConfirm={rejectApplication}
          onClose={() => setConfirmReject(false)}
          busy={busy}
        />
      )}
    </>
  );
}
