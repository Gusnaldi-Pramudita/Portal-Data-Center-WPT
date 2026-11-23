import { useState } from "react";
import { api } from "../../api.js";
import { Button, DataTable, Modal, PageHeading, StatusBadge, TableSkeleton, useToast } from "../../components/ui/index.jsx";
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

export default function UsersPage() {
  const { data, loading, error, reload } = useResource("/api/internal/users");
  const [dialogUser, setDialogUser] = useState(undefined);
  const { Toast, show } = useToast();
  const pendingUsers = (data || []).filter((user) => user.role === "client" && user.accountType === "primary" && user.accountStatus === "pending");
  const columns = [
    { key: "name", label: "PENGGUNA", render: (user) => <div><strong>{user.name}</strong>{user.company && <small className="cell-sub">{user.company}</small>}<small className="cell-sub">{user.email}</small></div> },
    { key: "role", label: "AKSES", render: (user) => user.role === "admin" ? "Admin WPT" : user.accountType === "staff" ? <div><strong>Staff customer</strong><small className="cell-sub">{user.customerName || "Akun perusahaan"}</small></div> : "Customer admin" },
    { key: "permissions", label: "IZIN CUSTOMER", render: (user) => user.role === "client" ? <span className="permission-summary">{permissionOptions.filter(({ key }) => user.permissions?.[key]).length} dari {permissionOptions.length} modul aktif</span> : "Seluruh modul internal" },
    { key: "status", label: "STATUS", render: (user) => <StatusBadge value={user.accountStatus === "pending" ? "Menunggu persetujuan" : user.accountStatus === "rejected" ? "Ditolak" : "Aktif"} /> },
    { key: "actions", label: "", render: (user) => <Button variant="secondary" onClick={() => setDialogUser(user)}>{user.accountStatus === "pending" ? "Tinjau" : "Kelola"}</Button> }
  ];
  const pendingColumns = [
    { key: "name", label: "PEMOHON", render: (user) => <div><strong>{user.name}</strong><small className="cell-sub">{user.email}</small></div> },
    { key: "company", label: "PERUSAHAAN" },
    { key: "requestedAt", label: "TANGGAL DAFTAR", render: (user) => user.requestedAt ? new Date(user.requestedAt).toLocaleDateString("id-ID") : "—" },
    { key: "actions", label: "", render: (user) => <Button onClick={() => setDialogUser(user)}>Tinjau permohonan</Button> }
  ];

  async function saveUser(values) {
    const endpoint = values.id
      ? `/api/internal/users/${encodeURIComponent(values.id)}`
      : "/api/internal/users";
    const result = await api(endpoint, { method: values.id ? "PATCH" : "POST", body: values });
    setDialogUser(undefined);
    show(result.notification?.message || (values.accountStatus === "active" ? "Akun customer disetujui dan kini dapat masuk." : values.accountStatus === "rejected" ? "Permohonan akun ditolak." : values.id ? "Akun dan izin berhasil diperbarui." : "Akun berhasil dibuat."));
    await reload();
  }

  return <>
    <PageHeading eyebrow="INTERNAL / ACCESS CONTROL" title="Pengguna & akses" description="Kelola akun tim WPT dan tentukan fitur yang tersedia bagi setiap customer." action={<Button icon="plus" onClick={() => setDialogUser(null)}>Tambah pengguna</Button>} />
    <div className="role-cards role-cards-two">
      <article><span className="role-chip role-admin">ADMIN WPT</span><strong>Administrator WPT</strong><p>Akses internal penuh untuk inventaris, kabinet, Smart Hands, approval, keuangan, dan konfigurasi portal.</p></article>
      <article><span className="role-chip role-customer">CUSTOMER</span><strong>Akun customer</strong><p>Pendaftar menunggu persetujuan WPT. Izin modul diatur Admin WPT sebelum akun dapat masuk.</p></article>
    </div>
    {pendingUsers.length > 0 && <section className="panel pending-users-panel"><div className="table-toolbar"><div><h2>Permohonan customer</h2><p>{pendingUsers.length} pendaftaran menunggu pemeriksaan dan pengaturan izin.</p></div></div><DataTable columns={pendingColumns} rows={pendingUsers} /></section>}
    <section className="panel"><div className="table-toolbar"><div><h2>Daftar pengguna</h2><p>{data?.length || 0} akun terdaftar. Seluruh pengaturan akses dilakukan oleh Admin WPT.</p></div></div>{error ? <div className="notice notice-error">{error}</div> : loading ? <TableSkeleton rows={5} columns={columns.length} /> : <DataTable columns={columns} rows={data} empty="Belum ada pengguna." />}</section>
    <Toast />
    {dialogUser !== undefined && <UserDialog user={dialogUser} onClose={() => setDialogUser(undefined)} onSave={saveUser} />}
  </>;
}

function UserDialog({ user, onClose, onSave }) {
  const isEditing = Boolean(user);
  const isPending = user?.accountStatus === "pending";
  const [role, setRole] = useState(user?.role || "client");
  const [permissions, setPermissions] = useState({ ...defaultPermissions, ...user?.permissions });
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
    }
  }

  return <Modal title={isEditing ? "Kelola akun" : "Buat akun baru"} onClose={onClose}>
    <form className="modal-form" onSubmit={submit}>
      {isPending && <div className="notice notice-info">Tinjau data pendaftar, pilih izin customer, lalu setujui atau tolak permohonan.</div>}
      <label>Nama lengkap<input name="name" defaultValue={user?.name || ""} autoComplete="name" required /></label>
      <label>{isEditing ? "Email akun (tetap)" : "Email"}<input name="email" type="email" defaultValue={user?.email || ""} autoComplete="email" readOnly={isEditing} required /></label>
      {isEditing && <p className="user-dialog-note">Email login tidak dapat diubah setelah akun dibuat.</p>}
      {isPending ? <label>Jenis akun<input value="Customer" readOnly /></label> : <label>Jenis akun<select value={role} onChange={(event) => setRole(event.target.value)}><option value="client">Customer</option><option value="admin">Admin WPT</option></select></label>}
      {role === "client" && <label>Nama perusahaan<input name="company" defaultValue={user?.company || ""} maxLength={160} required={!isPending && (!isEditing || user?.role !== "client")} /></label>}
      {role === "client" && <fieldset className="permission-fieldset"><legend>Izin customer</legend><p>Akses API customer mengikuti pilihan di bawah ini.</p>{permissionOptions.map(({ key, title, description }) => <label className="permission-option" key={key}><input type="checkbox" checked={Boolean(permissions[key])} onChange={(event) => setPermissions((current) => ({ ...current, [key]: event.target.checked }))} /><span><strong>{title}</strong><small>{description}</small></span></label>)}</fieldset>}
      <label>{isEditing ? "Ganti kata sandi (opsional)" : "Kata sandi sementara"}<input name="password" type="password" minLength={8} maxLength={128} required={!isEditing} autoComplete="new-password" placeholder={isEditing ? "Kosongkan jika tidak diubah" : "8-128 karakter"} /></label>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><Button type="button" variant="secondary" onClick={onClose}>Batal</Button>{isPending && <Button type="button" variant="reject" onClick={rejectApplication} disabled={busy}>Tolak permohonan</Button>}<Button type="submit" disabled={busy}>{busy ? "Menyimpan..." : isPending ? "Setujui & aktifkan" : isEditing ? "Simpan perubahan" : "Buat akun"}</Button></div>
    </form>
  </Modal>;
}
