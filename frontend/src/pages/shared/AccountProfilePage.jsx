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

const MODULE_LABELS = [
  { key: "servers", label: "Server & Layanan Saya" },
  { key: "requestInventory", label: "Inventaris & Request Barang" },
  { key: "tickets", label: "Riwayat Smart Hands" },
  { key: "requestSmartHands", label: "Ajukan Smart Hands" },
  { key: "invoices", label: "Invoice & Tagihan" },
  { key: "arrivalRequests", label: "Kedatangan Data Center" },
  { key: "manageStaff", label: "Kelola Akun Staff" }
];

export default function AccountProfilePage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const { Toast, show } = useToast();

  if (!user) return null;

  const isInternal = user.role === "admin";
  const isStaff = user.role === "client" && user.accountType === "staff";
  const activeModules = isInternal
    ? MODULE_LABELS.length
    : MODULE_LABELS.filter(({ key }) => user.permissions?.[key] === true).length;

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await api("/api/auth/logout", { method: "POST" });
      logout();
      navigate("/", { replace: true });
    } catch (err) {
      show(err.message || "Perubahan belum tersimpan. Periksa koneksi dan coba lagi.");
      setSigningOut(false);
      setConfirmLogout(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow={isInternal ? "INTERNAL / AKUN & PROFIL" : "CUSTOMER / AKUN & PROFIL"}
        title="Profil & Keamanan Akun"
        description="Informasi identitas akun, peran akses, izin modul aktif, dan status sesi portal Anda."
        action={
          <Button type="button" variant="secondary" icon="logout" onClick={() => setConfirmLogout(true)}>
            Keluar dari sesi
          </Button>
        }
      />

      <div className="stats-grid">
        <StatCard
          label="Peran akun"
          value={isInternal ? "Admin WPT" : isStaff ? "Staff Customer" : "Customer Admin"}
          note={isInternal ? "Akses internal penuh" : user.company || user.customerName || "Akun perusahaan"}
          icon="users"
          tone="blue"
        />
        <StatCard
          label="Modul diizinkan"
          value={`${activeModules} modul`}
          note={isInternal ? "Seluruh modul operasional & admin" : "Sesuai pengaturan Admin WPT"}
          icon="checkCircle"
          tone="green"
        />
        <StatCard
          label="Status sesi"
          value="Aktif"
          note="Autentikasi cookie sesi terenkripsi"
          icon="activity"
          tone="green"
        />
      </div>

      <div className="settings-grid">
        <section className="panel settings-panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">IDENTITAS AKUN (READ-ONLY)</span>
              <h2>Informasi pengguna</h2>
            </div>
            <StatusBadge value="Aktif" />
          </div>
          <dl className="settings-details">
            <div>
              <dt>Nama tampilan</dt>
              <dd>{user.name}</dd>
            </div>
            <div>
              <dt>Email login</dt>
              <dd>{user.email}</dd>
            </div>
            <div>
              <dt>Peran portal</dt>
              <dd>{isInternal ? "Administrator WPT" : isStaff ? "Staff Customer" : "Customer Admin"}</dd>
            </div>
            {!isInternal && (
              <div>
                <dt>Perusahaan</dt>
                <dd>{user.company || user.customerName || "—"}</dd>
              </div>
            )}
          </dl>
          <div style={{ padding: "0 16px 16px" }}>
            <InlineNotice>
              Perubahan data akun dan reset kata sandi dikelola melalui{" "}
              {isInternal ? (
                <Link className="text-link" to="/admin/users">
                  Pengguna & akses
                </Link>
              ) : isStaff ? (
                "Customer Admin perusahaan Anda"
              ) : (
                "Administrator WPT"
              )}
              .
            </InlineNotice>
          </div>
        </section>

        <section className="panel settings-panel">
          <div className="panel-heading">
            <div>
              <span className="panel-kicker">OTORISASI & KEAMANAN</span>
              <h2>Hak akses modul</h2>
            </div>
          </div>
          <div style={{ padding: "0 16px 16px" }}>
            {isInternal ? (
              <InlineNotice>
                Akun Administrator WPT memiliki akses penuh ke seluruh modul operasional, inventaris, billing, dan konfigurasi email.
              </InlineNotice>
            ) : (
              <div className="stack-list" style={{ padding: 0 }}>
                {MODULE_LABELS.map(({ key, label }) => {
                  const allowed = user.permissions?.[key] === true;
                  return (
                    <div className="list-row" key={key}>
                      <Icon name={allowed ? "checkCircle" : "xCircle"} size={16} />
                      <div className="list-row-copy">
                        <strong>{label}</strong>
                        <small>{allowed ? "Diizinkan untuk akun Anda" : "Tidak diaktifkan"}</small>
                      </div>
                      <StatusBadge value={allowed ? "Aktif" : "Dibatalkan"} />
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
          title="Keluar dari Portal WPTech?"
          message="Sesi Anda saat ini akan diakhiri dan Anda perlu masuk kembali untuk mengakses portal."
          confirmLabel="Ya, keluar"
          onConfirm={handleLogout}
          onClose={() => setConfirmLogout(false)}
          busy={signingOut}
        />
      )}

      <Toast />
    </>
  );
}
