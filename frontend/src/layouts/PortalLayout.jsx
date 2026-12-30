import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api.js";
import { Breadcrumbs, Icon, useToast } from "../components/ui/index.jsx";
import ThemeToggle from "../components/ThemeToggle.jsx";
import LanguageToggle from "../components/LanguageToggle.jsx";
import PageTransition from "../components/animations/PageTransition.jsx";
import { useAuth } from "../auth.jsx";
import { useT } from "../i18n.jsx";
import { BILLING_ENABLED } from "../config.js";
import wptLogo from "../assets/wpt-logo.png";

const internalNav = [
  { to: "/admin", labelKey: "nav.overview", icon: "grid", end: true },
  { sectionKey: "nav.operations" },
  { to: "/admin/inventory", labelKey: "nav.inventory", icon: "server" },
  { to: "/admin/cabinets", labelKey: "nav.cabinets", icon: "rack" },
  { to: "/admin/tickets", labelKey: "nav.tickets", icon: "ticket" },
  { to: "/admin/approvals", labelKey: "nav.approvals", icon: "approval" },
  { to: "/admin/arrivals", labelKey: "nav.arrivals", icon: "users" },
  { sectionKey: "nav.finance" },
  { to: "/admin/billing", labelKey: "nav.billing", icon: "invoice" },
  { to: "/admin/invoices", labelKey: "nav.invoices", icon: "invoice" },
  { to: "/admin/activity", labelKey: "nav.activity", icon: "activity" },
  { to: "/admin/users", labelKey: "nav.users", icon: "users", adminOnly: true },
  { sectionKey: "nav.configuration" },
  { to: "/admin/settings/email", labelKey: "nav.settingsEmail", icon: "settings", adminOnly: true },
  { to: "/admin/profile", labelKey: "nav.profile", icon: "users" }
];

const customerNav = [
  { to: "/portal", labelKey: "nav.overview", icon: "grid", end: true },
  { sectionKey: "nav.myServices" },
  { to: "/portal/servers", labelKey: "nav.servers", icon: "server", permission: "servers" },
  { to: "/portal/inventory", labelKey: "nav.inventoryMovements", icon: "activity", permission: "requestInventory" },
  { to: "/portal/tickets", labelKey: "nav.smartHands", icon: "ticket", anyPermission: ["tickets", "requestSmartHands"] },
  { to: "/portal/billing", labelKey: "nav.invoicesBilling", icon: "invoice", permission: "invoices" },
  { to: "/portal/arrivals", labelKey: "nav.arrivalsDc", icon: "users", permission: "arrivalRequests" },
  { to: "/portal/staff", labelKey: "nav.staff", icon: "users", permission: "manageStaff" },
  { sectionKey: "nav.myAccount" },
  { to: "/portal/profile", labelKey: "nav.profile", icon: "settings" }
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
  const { t, language } = useT();
  const isInternal = audience === "internal";

  const links = useMemo(() => {
    const baseNav = isInternal
      ? (BILLING_ENABLED
          ? internalNav
          : internalNav.filter(
              (item) =>
                item.to !== "/admin/billing" &&
                item.to !== "/admin/invoices" &&
                item.sectionKey !== "nav.finance"
            ))
      : BILLING_ENABLED
        ? customerNav
        : customerNav.filter((item) => item.to !== "/portal/billing");

    return baseNav
      .filter((item) => {
        if (item.adminOnly && user.role !== "admin") return false;
        if (item.permission && user.permissions?.[item.permission] !== true) return false;
        if (item.anyPermission && !item.anyPermission.some((permission) => user.permissions?.[permission] === true)) {
          return false;
        }
        return true;
      })
      .map((item) =>
        item.sectionKey
          ? { ...item, label: t(item.sectionKey) }
          : { ...item, label: t(item.labelKey) }
      );
  }, [isInternal, user, t]);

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

  const portalName = isInternal ? t("layout.portalInternal") : t("layout.portalCustomer");
  const breadcrumbItems = [
    { label: t("breadcrumb.home") },
    { label: portalName },
    ...(activeRoute && activeRoute.to !== (isInternal ? "/admin" : "/portal") ? [{ label: activeRoute.label }] : [])
  ];

  return (
    <div className={`portal-shell ${collapsed ? "is-collapsed" : ""} ${mobileOpen ? "is-mobile-open" : ""}`}>
      <a className="skip-link" href="#main-content">
        {t("skip.main")}
      </a>

      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside className="sidebar" aria-label={t("sidebar.navigation")}>
        <div className="sidebar-header">
          <NavLink className="brand" to={isInternal ? "/admin" : "/portal"} title={t("brand.home")}>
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
            aria-label={collapsed ? t("sidebar.expand") : t("sidebar.collapse")}
            title={collapsed ? t("sidebar.expand") : t("sidebar.collapse")}
          >
            <Icon name={collapsed ? "chevronRight" : "chevronLeft"} size={16} />
          </button>
          <button
            type="button"
            className="sidebar-close"
            onClick={() => setMobileOpen(false)}
            aria-label={t("sidebar.close")}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="portal-label">
          {isInternal ? t("sidebar.internalOperations") : t("sidebar.customerPortal")}
        </div>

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
            <i aria-hidden="true" /> <span>{t("sidebar.portalActive")}</span>
          </div>
          <NavLink
            className="profile-button"
            to={isInternal ? "/admin/profile" : "/portal/profile"}
            title={t("profile.title")}
          >
            <span className="avatar" aria-hidden="true">
              {user.name?.slice(0, 1).toUpperCase()}
            </span>
            <span className="profile-copy">
              <strong>{user.name}</strong>
              <small>
                {isInternal
                  ? t("profile.roleAdmin")
                  : user.accountType === "staff"
                    ? t("profile.roleStaff")
                    : t("profile.roleCustomer")}
              </small>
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
              aria-label={t("auth.menuOpen")}
              aria-expanded={mobileOpen}
            >
              <Icon name="menu" size={18} />
            </button>
            <Breadcrumbs items={breadcrumbItems} />
          </div>

          <div className="topbar-meta">
            <span className="topbar-status">
              <i aria-hidden="true" /> {t("layout.portalActive")}
            </span>
            <time className="topbar-date">
              {new Intl.DateTimeFormat(language === "id" ? "id-ID" : "en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date())}
            </time>
            <span className="avatar avatar-small" aria-hidden="true">
              {user.name?.slice(0, 1).toUpperCase()}
            </span>
            <LanguageToggle />
            <ThemeToggle />
            <button
              type="button"
              className="logout-button"
              onClick={signOut}
              disabled={signingOut}
              aria-label={t("auth.logout")}
              title={t("auth.logout")}
            >
              <Icon name="logout" size={16} />
              <span className="logout-label">{signingOut ? t("auth.logoutBusy") : t("auth.logout")}</span>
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
            {t("footer.center")} <b>·</b> {isInternal ? t("footer.internal") : t("footer.customer")}
          </span>
        </footer>
      </main>
      <Toast />
    </div>
  );
}
