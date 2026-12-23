import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { Breadcrumbs, Icon, useToast } from "../components/ui/index.jsx";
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
  { to: "/admin/settings/email", label: "Konfigurasi email", icon: "settings", adminOnly: true },
  { to: "/admin/profile", label: "Profil & akun", icon: "users" }
];

const customerNav = [
  { to: "/portal", label: "Ringkasan", icon: "grid", end: true },
  { section: "LAYANAN SAYA" },
  { to: "/portal/servers", label: "Server saya", icon: "server", permission: "servers" },
  { to: "/portal/inventory", label: "Pergerakan barang", icon: "activity", permission: "requestInventory" },
  { to: "/portal/tickets", label: "Smart Hands", icon: "ticket", anyPermission: ["tickets", "requestSmartHands"] },
  { to: "/portal/billing", label: "Invoice & tagihan", icon: "invoice", permission: "invoices" },
  { to: "/portal/arrivals", label: "Kedatangan DC", icon: "users", permission: "arrivalRequests" },
  { to: "/portal/staff", label: "Akun staff", icon: "users", permission: "manageStaff" },
  { section: "AKUN SAYA" },
  { to: "/portal/profile", label: "Profil & akun", icon: "settings" }
];

export default function PortalLayout({ audience }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem("wpt_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });
  const { Toast, show } = useToast();
  const isInternal = audience === "internal";

  const links = useMemo(
    () =>
      (isInternal ? internalNav : customerNav).filter((item) => {
        if (item.adminOnly && user.role !== "admin") return false;
        if (item.permission && user.permissions?.[item.permission] !== true) return false;
        if (item.anyPermission && !item.anyPermission.some((permission) => user.permissions?.[permission] === true)) {
          return false;
        }
        return true;
      }),
    [isInternal, user]
  );

  const activeRoute = useMemo(() => {
    const candidates = links.filter((item) => !item.section && item.to);
    return (
      candidates.find((item) => (item.end ? location.pathname === item.to : location.pathname.startsWith(item.to))) ||
      candidates[0]
    );
  }, [links, location.pathname]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(event) {
      if (event.key === "Escape") setMobileOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  function toggleCollapse() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("wpt_sidebar_collapsed", String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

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

  const portalName = isInternal ? "Portal Internal" : "Portal Customer";
  const breadcrumbItems = [
    { label: "WPT Data Center" },
    { label: portalName },
    ...(activeRoute && activeRoute.label !== "Ringkasan" ? [{ label: activeRoute.label }] : [])
  ];

  return (
    <div className={`portal-shell ${collapsed ? "is-collapsed" : ""} ${mobileOpen ? "is-mobile-open" : ""}`}>
      <a className="skip-link" href="#main-content">
        Lewati ke konten utama
      </a>

      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside className="sidebar" aria-label="Navigasi utama">
        <div className="sidebar-header">
          <NavLink className="brand" to={isInternal ? "/admin" : "/portal"} title="WPTech Data Center">
            <img className="brand-logo" src={wptLogo} alt="WPT Tech" />
            <span className="brand-copy">
              <strong>DATA CENTER</strong>
              <small>OPERATIONS PORTAL</small>
            </span>
          </NavLink>
          <button
            type="button"
            className="sidebar-toggle"
            onClick={toggleCollapse}
            aria-label={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
            title={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
          >
            <Icon name={collapsed ? "chevronRight" : "chevronLeft"} size={16} />
          </button>
          <button
            type="button"
            className="sidebar-close"
            onClick={() => setMobileOpen(false)}
            aria-label="Tutup menu navigasi"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="portal-label">{isInternal ? "INTERNAL OPERATIONS" : "CUSTOMER PORTAL"}</div>

        <nav className="side-nav">
          {links.map((item) =>
            item.section ? (
              <div className="nav-section" key={item.section}>
                {item.section}
              </div>
            ) : (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
              >
                <Icon name={item.icon} size={18} />
                <span className="nav-label">{item.label}</span>
              </NavLink>
            )
          )}
        </nav>

        <div className="sidebar-bottom">
          <div className="connection-status">
            <i aria-hidden="true" /> <span>Portal aktif</span>
          </div>
          <NavLink
            className="profile-button"
            to={isInternal ? "/admin/profile" : "/portal/profile"}
            title="Profil & Keamanan Akun"
          >
            <span className="avatar" aria-hidden="true">
              {user.name?.slice(0, 1).toUpperCase()}
            </span>
            <span className="profile-copy">
              <strong>{user.name}</strong>
              <small>{isInternal ? "Administrator WPT" : user.accountType === "staff" ? "Staff customer" : "Customer admin"}</small>
            </span>
          </NavLink>
        </div>
      </aside>

      <main className="main-content" id="main-content" tabIndex={-1}>
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-button"
              onClick={() => setMobileOpen(true)}
              aria-label="Buka menu navigasi"
              aria-expanded={mobileOpen}
            >
              <Icon name="menu" size={18} />
            </button>
            <Breadcrumbs items={breadcrumbItems} />
          </div>

          <div className="topbar-meta">
            <span className="topbar-status">
              <i aria-hidden="true" /> PORTAL AKTIF
            </span>
            <time className="topbar-date">
              {new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" }).format(new Date())}
            </time>
            <span className="avatar avatar-small" aria-hidden="true">
              {user.name?.slice(0, 1).toUpperCase()}
            </span>
            <button
              type="button"
              className="logout-button"
              onClick={signOut}
              disabled={signingOut}
              aria-label="Keluar dari portal"
              title="Keluar"
            >
              <Icon name="logout" size={16} />
              <span className="logout-label">{signingOut ? "Keluar..." : "Keluar"}</span>
            </button>
          </div>
        </header>

        <section className="page-content">
          <PageTransition key={location.pathname}>
            <Outlet />
          </PageTransition>
        </section>

        <footer className="footer">
          <span>© {new Date().getFullYear()} PT Widjaja Piranti Teknologi</span>
          <span>
            DATA CENTER PORTAL <b>·</b> {isInternal ? "INTERNAL" : "CUSTOMER"}
          </span>
        </footer>
      </main>
      <Toast />
    </div>
  );
}
