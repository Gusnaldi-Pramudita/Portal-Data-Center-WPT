import { useState } from "react";
import { api } from "../../api.js";
import { useAuth } from "../../auth.jsx";
import { Button, DataTable, Modal, PageHeading, TableSkeleton, useToast } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

const staffPermissions = [
  { key: "servers", label: "Lihat server" },
  { key: "requestInventory", label: "Lihat inventaris & request barang" },
  { key: "tickets", label: "Lihat riwayat Smart Hands" },
  { key: "requestSmartHands", label: "Ajukan Smart Hands" },
  { key: "invoices", label: "Lihat invoice" },
  { key: "arrivalRequests", label: "Ajukan kedatangan" }
];

export default function CustomerStaffPage() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useResource("/api/customer/staff", user.permissions?.manageStaff === true);
  const [dialogUser, setDialogUser] = useState(undefined);
  const { Toast, show } = useToast();
  const columns = [
    { key: "name", label: "STAFF", render: (staff) => <div><strong>{staff.name}</strong><small className="cell-sub">{staff.email}</small></div> },
    { key: "permissions", label: "AKSES", render: (staff) => <span className="permission-summary">{staffPermissions.filter(({ key }) => staff.permissions?.[key]).length} modul diizinkan</span> },
    { key: "actions", label: "", render: (staff) => <Button variant="secondary" onClick={() => setDialogUser(staff)}>Kelola akses</Button> }
  ];

  async function save(values) {
    const url = values.id
      ? `/api/customer/staff/${encodeURIComponent(values.id)}`
      : "/api/customer/staff";
    const result = await api(url, { method: values.id ? "PATCH" : "POST", body: values });
    setDialogUser(undefined);
    show(result.notification?.message || (values.id ? "Akun staff diperbarui." : "Akun staff berhasil dibuat."));
    await reload();
  }

  return <>
    <PageHeading eyebrow="CUSTOMER / ACCESS CONTROL" title="Akun staff" description="Undang rekan kerja ke portal. Izin staff tidak dapat melebihi akses customer utama." action={<Button icon="plus" onClick={() => setDialogUser(null)}>Tambah staff</Button>} />
    <div className="notice notice-info"><span className="audit-live-dot" /><span><strong>Akses terisolasi per perusahaan</strong><small>Staff hanya dapat melihat data perusahaan Anda. Akun staff tidak dapat membuat akun lain atau mengubah pengaturan perusahaan.</small></span></div>
    <section className="panel"><div className="table-toolbar"><div><h2>Staff perusahaan</h2><p>{data?.length || 0} akun staff terdaftar.</p></div></div>{error ? <div className="notice notice-error">{error}</div> : loading ? <TableSkeleton rows={4} columns={3} /> : <DataTable columns={columns} rows={data || []} empty="Belum ada akun staff. Tambahkan akun untuk rekan kerja Anda." />}</section>
    <Toast />
    {dialogUser !== undefined && <StaffDialog user={dialogUser} ownerPermissions={user.permissions || {}} onClose={() => setDialogUser(undefined)} onSave={save} />}
  </>;
}

function StaffDialog({ user, ownerPermissions, onClose, onSave }) {
  const isEditing = Boolean(user);
  const [permissions, setPermissions] = useState(() => Object.fromEntries(
    staffPermissions.map(({ key }) => [key, Boolean(user?.permissions?.[key])])
  ));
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

  return <Modal title={isEditing ? "Kelola akun staff" : "Tambah akun staff"} onClose={onClose}>
    <form className="modal-form" onSubmit={submit}>
      <label>Nama lengkap<input name="name" defaultValue={user?.name || ""} autoComplete="name" maxLength={100} required /></label>
      <label>Email login<input name="email" type="email" defaultValue={user?.email || ""} autoComplete="email" readOnly={isEditing} required /></label>
      {isEditing && <p className="user-dialog-note">Email login tidak dapat diubah. Kata sandi dapat direset oleh customer admin.</p>}
      <fieldset className="permission-fieldset"><legend>Izin akun</legend><p>Izin tersedia dibatasi oleh modul yang aktif di akun utama Anda.</p>{staffPermissions.map(({ key, label }) => <label className="permission-option" key={key}><input type="checkbox" checked={permissions[key]} disabled={ownerPermissions[key] !== true} onChange={(event) => setPermissions((current) => ({ ...current, [key]: event.target.checked }))} /><span><strong>{label}</strong>{ownerPermissions[key] !== true && <small>Belum diizinkan untuk akun utama.</small>}</span></label>)}</fieldset>
      <label>{isEditing ? "Reset kata sandi (opsional)" : "Kata sandi sementara"}<input name="password" type="password" minLength={8} maxLength={128} required={!isEditing} autoComplete="new-password" placeholder={isEditing ? "Kosongkan jika tidak direset" : "8-128 karakter"} /></label>
      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="modal-actions"><Button type="button" variant="secondary" onClick={onClose}>Batal</Button><Button type="submit" disabled={busy}>{busy ? "Menyimpan..." : isEditing ? "Simpan perubahan" : "Buat akun staff"}</Button></div>
    </form>
  </Modal>;
}
