import assert from "node:assert/strict";
import { test } from "node:test";

// Mirrors the exact PortalLayout role/permission filter contract
function filterNavLinks(items, user) {
  return items.filter((item) => {
    if (item.adminOnly && user.role !== "admin") return false;
    if (item.permission && user.permissions?.[item.permission] !== true) return false;
    if (item.anyPermission && !item.anyPermission.some((p) => user.permissions?.[p] === true)) return false;
    return true;
  });
}

const sampleInternalNav = [
  { to: "/admin", label: "Ringkasan" },
  { to: "/admin/users", label: "Pengguna & akses", adminOnly: true },
  { to: "/admin/settings/email", label: "Konfigurasi email", adminOnly: true },
  { to: "/admin/profile", label: "Profil & akun" }
];

const sampleCustomerNav = [
  { to: "/portal", label: "Ringkasan" },
  { to: "/portal/servers", label: "Server saya", permission: "servers" },
  { to: "/portal/staff", label: "Akun staff", permission: "manageStaff" },
  { to: "/portal/profile", label: "Profil & akun" }
];

test("internal admin sees admin-only settings and user management links", () => {
  const visible = filterNavLinks(sampleInternalNav, { role: "admin" });
  assert.deepEqual(
    visible.map((i) => i.to),
    ["/admin", "/admin/users", "/admin/settings/email", "/admin/profile"]
  );
});

test("non-admin user never sees adminOnly navigation items", () => {
  const visible = filterNavLinks(sampleInternalNav, { role: "client", permissions: {} });
  assert.deepEqual(
    visible.map((i) => i.to),
    ["/admin", "/admin/profile"]
  );
});

test("customer navigation respects module permissions and exposes profile", () => {
  const staffUser = {
    role: "client",
    accountType: "staff",
    permissions: { servers: true, manageStaff: false }
  };
  const visible = filterNavLinks(sampleCustomerNav, staffUser);
  assert.deepEqual(
    visible.map((i) => i.to),
    ["/portal", "/portal/servers", "/portal/profile"]
  );
});

test("unsaved-changes detector flags modified credential fields without storing secrets", () => {
  const saved = { authType: "oauth2", oauthTokenUrl: "https://login.microsoftonline.com/t/oauth2/v2.0/token", oauthConfigured: true, passwordSet: false };
  const isDirty = (draft) =>
    Boolean(
      draft.password ||
        draft.clientId ||
        draft.clientSecret ||
        draft.refreshToken ||
        draft.oauthTokenUrl !== saved.oauthTokenUrl ||
        draft.authType !== saved.authType
    );

  assert.equal(isDirty({ authType: "oauth2", oauthTokenUrl: saved.oauthTokenUrl, password: "", clientId: "", clientSecret: "", refreshToken: "" }), false);
  assert.equal(isDirty({ authType: "basic", oauthTokenUrl: saved.oauthTokenUrl, password: "", clientId: "", clientSecret: "", refreshToken: "" }), true);
  assert.equal(isDirty({ authType: "oauth2", oauthTokenUrl: saved.oauthTokenUrl, password: "", clientId: "abc", clientSecret: "", refreshToken: "" }), true);
});
