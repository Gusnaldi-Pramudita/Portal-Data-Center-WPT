import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth.jsx";
import InternalLayout from "./layouts/InternalLayout.jsx";
import CustomerLayout from "./layouts/CustomerLayout.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import InternalDashboard from "./pages/internal/DashboardPage.jsx";
import InventoryPage from "./pages/internal/InventoryPage.jsx";
import CabinetsPage from "./pages/internal/CabinetsPage.jsx";
import InternalTickets from "./pages/internal/TicketsPage.jsx";
import ApprovalsPage from "./pages/internal/ApprovalsPage.jsx";
import InvoicesPage from "./pages/internal/InvoicesPage.jsx";
import BillingMvpPage from "./pages/internal/BillingMvpPage.jsx";
import AdminBillingPage from "./pages/internal/BillingPage.jsx";
import ActivityPage from "./pages/internal/ActivityPage.jsx";
import UsersPage from "./pages/internal/UsersPage.jsx";
import EmailSettingsPage from "./pages/internal/EmailSettingsPage.jsx";
import AccountProfilePage from "./pages/shared/AccountProfilePage.jsx";
import CustomerDashboard from "./pages/customer/DashboardPage.jsx";
import ServersPage from "./pages/customer/ServersPage.jsx";
import CustomerInventoryPage from "./pages/customer/InventoryPage.jsx";
import CustomerTickets from "./pages/customer/TicketsPage.jsx";
import BillingPage from "./pages/customer/BillingPage.jsx";
import CustomerStaffPage from "./pages/customer/StaffPage.jsx";
import CustomerArrivalsPage from "./pages/customer/ArrivalsPage.jsx";
import ArrivalsPage from "./pages/internal/ArrivalsPage.jsx";
import MaintenancePage from "./pages/MaintenancePage.jsx";
import { LoadingScreen } from "./components/ui/index.jsx";
import { BILLING_ENABLED } from "./config.js";

function PortalGuard({ audience }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <LoadingScreen />;
  if (!user) return <Navigate to="/" state={{ from: location }} replace />;
  const isCustomer = user.role === "client";
  if ((audience === "customer") !== isCustomer) return <Navigate to={isCustomer ? "/portal" : "/admin"} replace />;
  return <Outlet />;
}

function CustomerPermissionGuard({ permission, anyOf = [] }) {
  const { user } = useAuth();
  const allowed = permission
    ? user.permissions?.[permission] === true
    : anyOf.some((key) => user.permissions?.[key] === true);
  return allowed ? <Outlet /> : <Navigate to="/portal" replace />;
}

function EntryRoute() {
  const { user, ready } = useAuth();
  if (!ready) return <LoadingScreen />;
  return user ? <Navigate to={user.role === "client" ? "/portal" : "/admin"} replace /> : <LoginPage />;
}

function AppRoutes() {
  return <Routes>
    <Route path="/maintenance" element={<MaintenancePage />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route path="/" element={<EntryRoute />} />
    <Route element={<PortalGuard audience="internal" />}>
      <Route path="/admin" element={<InternalLayout />}>
        <Route index element={<InternalDashboard />} />
        <Route path="inventory" element={<Navigate to="/admin/inventory/wpt" replace />} />
        <Route path="inventory/:owner" element={<InventoryPage />} />
        <Route path="cabinets" element={<CabinetsPage />} />
        <Route path="tickets" element={<InternalTickets />} />
        <Route path="approvals" element={<ApprovalsPage />} />
        <Route path="arrivals" element={<ArrivalsPage />} />
        <Route path="invoices" element={BILLING_ENABLED ? <InvoicesPage /> : <Navigate to="/admin" replace />} />
        <Route path="billing" element={BILLING_ENABLED ? <AdminBillingPage /> : <Navigate to="/admin" replace />} />
        <Route path="activity" element={<ActivityPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="settings/email" element={<EmailSettingsPage />} />
        <Route path="profile" element={<AccountProfilePage />} />
      </Route>
    </Route>
    <Route element={<PortalGuard audience="customer" />}>
      <Route path="/portal" element={<CustomerLayout />}>
        <Route index element={<CustomerDashboard />} />
        <Route element={<CustomerPermissionGuard permission="manageStaff" />}><Route path="staff" element={<CustomerStaffPage />} /></Route>
        <Route element={<CustomerPermissionGuard permission="arrivalRequests" />}><Route path="arrivals" element={<CustomerArrivalsPage />} /></Route>
        <Route element={<CustomerPermissionGuard permission="servers" />}><Route path="servers" element={<ServersPage />} /></Route>
        <Route element={<CustomerPermissionGuard permission="requestInventory" />}><Route path="inventory" element={<CustomerInventoryPage />} /></Route>
        <Route element={<CustomerPermissionGuard anyOf={["tickets", "requestSmartHands"]} />}><Route path="tickets" element={<CustomerTickets />} /></Route>
        <Route element={<CustomerPermissionGuard permission="invoices" />}><Route path="billing" element={BILLING_ENABLED ? <BillingPage /> : <Navigate to="/portal" replace />} /></Route>
        <Route path="profile" element={<AccountProfilePage />} />
      </Route>
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}

export default function App() {
  return <AuthProvider><AppRoutes /></AuthProvider>;
}
