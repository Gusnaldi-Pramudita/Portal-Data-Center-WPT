import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useState } from "react";
import { api } from "../api.js";
import { Icon, useToast } from "../components/ui/index.jsx";
import PageTransition from "../components/animations/PageTransition.jsx";
import { useAuth } from "../auth.jsx";
import wptLogo from "../assets/wpt-logo.png";

const internalNav = [
  { to: "/admin", label: "Ringkasan", icon: "grid", end: true },
  { section: "OPERASIONAL" },
  { to: "/admin/inventory", label: "Inventaris", icon: "server" },
  { to: "/admin/cabinets", label: "Rak kabinet", icon: "rack" },
  { to: "/admin/tickets", label: "Smart Hands", icon: "ticket" },
  { to: "/admin/approvals", label: "Persetujuan", icon: "approval" },
  { to: "/admin/arrivals", label: "Kedatangan", icon: "users" },
  { section: "KEUANGAN & AKSES" },
  { to: "/admin/billing", label: "Billing Laravel", icon: "invoice" },
  { to: "/admin/invoices", label: "Invoice", icon: "invoice" },
  { to: "/admin/activity", label: "Audit aktivitas", icon: "activity" },
  { to: "/admin/users", label: "Pengguna & akses", icon: "users", adminOnly: true },
  { section: "KONFIGURASI" },
  { to: "/admin/settings/email", label: "Konfigurasi email", icon: "settings", adminOnly: true }
];

const customerNav = [
  { to: "/portal", label: "Ringkasan", icon: "grid", end: true },
  { section: "LAYANAN SAYA" },
  { to: "/portal/servers", label: "Server saya", icon: "server", permission: "servers" },
  { to: "/portal/inventory", label: "Pergerakan barang", icon: "activity", permission: "requestInventory" },
  { to: "/portal/tickets", label: "Smart Hands", icon: "ticket", anyPermission: ["tickets", "requestSmartHands"] },
  { to: "/portal/billing", label: "Invoice & tagihan", icon: "invoice", permission: "invoices" },
  { to: "/portal/arrivals", label: "Kedatangan DC", icon: "users", permission: "arrivalRequests" },
  { to: "/portal/staff", label: "Akun staff", icon: "users", permission: "manageStaff" }
];

export default function PortalLayout({ audience }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const { Toast, show } = useToast();
  const isInternal = audience === "internal";
  const links = (isInternal ? internalNav : customerNav).filter((item) => {
    if (item.adminOnly && user.role !== "admin") return false;
    if (item.permission && user.permissions?.[item.permission] !== true) return false;
    if (item.anyPermission && !item.anyPermission.some((permission) => user.permissions?.[permission] === true)) return false;
    return true;
  });

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await api("/api/auth/logout", { method: "POST" });
      logout();
      navigate("/", { replace: true });
    } catch (error) {
      console.error("Logout gagal:", error);
      show(error.message || "Tidak dapat keluar. Silakan coba kembali.");
      setSigningOut(false);
    }
  }

  return <div className="portal-shell">
    <aside className="sidebar">
      <NavLink className="brand" to={isInternal ? "/admin" : "/portal"}><img className="brand-logo" src={wptLogo} alt="WPT Tech" /><span className="brand-copy"><strong>DATA CENTER</strong><small>OPERATIONS PORTAL</small></span></NavLink>
      <div className="portal-label">{isInternal ? "INTERNAL OPERATIONS" : "CUSTOMER PORTAL"}</div>
      <nav className="side-nav">{links.map((item, index) => item.section ? <div className="nav-section" key={item.section}>{item.section}</div> : <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}><Icon name={item.icon} size={17} /><span>{item.label}</span></NavLink>)}</nav>
      <div className="sidebar-bottom">
        <div className="connection-status"><i /> Portal aktif</div>
        <div className="profile-button"><span className="avatar">{user.name?.slice(0, 1).toUpperCase()}</span><span className="profile-copy"><strong>{user.name}</strong><small>{isInternal ? "Administrator WPT" : user.accountType === "staff" ? "Staff customer" : "Customer admin"}</small></span></div>
      </div>
    </aside>
    <main className="main-content"><header className="topbar"><div><span className="breadcrumb-muted">WPT Data Center</span><span className="breadcrumb-divider">/</span><strong>{isInternal ? "Portal Internal" : "Portal Customer"}</strong></div><div className="topbar-meta"><span><i /> PORTAL AKTIF</span><time>{new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" }).format(new Date())}</time><span className="avatar avatar-small">{user.name?.slice(0, 1).toUpperCase()}</span><button className="logout-button" onClick={signOut} disabled={signingOut} aria-label="Keluar dari portal" title="Keluar"><Icon name="logout" size={15} /><span>{signingOut ? "Keluar..." : "Keluar"}</span></button></div></header><section className="page-content"><PageTransition key={location.pathname}><Outlet /></PageTransition></section><footer className="footer"><span>© {new Date().getFullYear()} PT Widjaja Piranti Teknologi</span><span>DATA CENTER PORTAL <b>·</b> {isInternal ? "INTERNAL" : "CUSTOMER"}</span></footer></main>
    <Toast />
  </div>;
}
