const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const config = require("../config/env");

const seedPassword = "WptDemo2026!";
const defaultClientPermissions = Object.freeze({
  servers: true,
  tickets: true,
  requestSmartHands: true,
  requestInventory: true,
  invoices: true,
  arrivalRequests: true,
  manageStaff: true
});

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof password !== "string") return false;
  const [salt, expected] = stored.split(":");
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expectedBuffer = Buffer.from(expected, "hex");
  return actual.length === expectedBuffer.length && crypto.timingSafeEqual(actual, expectedBuffer);
}

function now() {
  return new Date().toISOString();
}

function createSeedData() {
  const timestamp = now();
  return {
    users: [
      { id: "usr-admin", name: "Administrator WPT", email: "admin@wpt.local", role: "admin", passwordHash: hashPassword(seedPassword) },
      { id: "usr-client", name: "Nadia Putri", email: "klien@wpt.local", role: "client", accountType: "primary", customerId: "usr-client", passwordHash: hashPassword(seedPassword), permissions: { ...defaultClientPermissions } }
    ],
    items: [
      { id: "itm-1001", direction: "Masuk", name: "Server Dell PowerEdge R750", serial: "DELL-R750-24A81", category: "Server", location: "A-03-U18", pic: "Rizky Pratama", company: "PT Nusantara Cloud", email: "klien@wpt.local", customerId: "usr-client", date: timestamp, status: "Tersimpan" },
      { id: "itm-1002", direction: "Masuk", name: "Switch Cisco Catalyst 9300", serial: "CSC9300-81B209", category: "Jaringan", location: "B-01-U22", pic: "Andi Wijaya", company: "PT WPT", email: "admin@wpt.local", date: timestamp, status: "Tersimpan" },
      { id: "itm-1003", direction: "Keluar", name: "UPS APC Smart-UPS 1500", serial: "APC-SMT-449120", category: "Daya", location: "Gudang", pic: "Maya Lestari", company: "PT Nusantara Cloud", email: "klien@wpt.local", customerId: "usr-client", date: timestamp, status: "Selesai" },
      { id: "itm-1004", direction: "Masuk", name: "Transceiver SFP+ 10G", serial: "SFP10G-9921XZ", category: "Jaringan", location: "B-02-U16", pic: "Rizky Pratama", company: "PT WPT", email: "admin@wpt.local", date: timestamp, status: "Tersimpan" }
    ],
    cabinets: [
      { id: "cab-a01", name: "A-01", room: "Data Hall A", totalU: 42, usedU: 31, power: "6.8 kW", status: "Aktif", items: ["Core router", "Firewall cluster", "Storage array"] },
      { id: "cab-a02", name: "A-02", room: "Data Hall A", totalU: 42, usedU: 24, power: "5.2 kW", status: "Aktif", items: ["Compute node × 6", "Load balancer"] },
      { id: "cab-a03", name: "A-03", room: "Data Hall A", totalU: 42, usedU: 36, power: "8.1 kW", status: "Hampir penuh", items: ["Dell R750 × 8", "Backup server", "Patch panel"] },
      { id: "cab-b01", name: "B-01", room: "Data Hall B", totalU: 42, usedU: 18, power: "3.7 kW", status: "Aktif", items: ["Cisco Catalyst × 4", "Fiber tray"] },
      { id: "cab-b02", name: "B-02", room: "Data Hall B", totalU: 42, usedU: 12, power: "2.9 kW", status: "Aktif", items: ["Storage node × 3", "Patch panel"] },
      { id: "cab-b03", name: "B-03", room: "Data Hall B", totalU: 42, usedU: 7, power: "1.8 kW", status: "Aktif", items: ["Spare capacity"] }
    ],
    tickets: [
      { id: "SHT-2401", title: "Pemasangan kabel fiber optik", description: "Hubungkan port uplink server baru ke switch ToR.", client: "PT Nusantara Cloud", email: "klien@wpt.local", requesterId: "usr-client", customerId: "usr-client", assignee: "Rizky Pratama", priority: "Tinggi", status: "Dalam proses", location: "A-03-U18", createdAt: timestamp, updatedAt: timestamp },
      { id: "SHT-2402", title: "Pemeriksaan status server", description: "Mohon cek indikator dan konektivitas server setelah maintenance.", client: "PT Nusantara Cloud", email: "klien@wpt.local", requesterId: "usr-client", customerId: "usr-client", assignee: "Belum ditugaskan", priority: "Normal", status: "Menunggu", location: "A-02-U14", createdAt: timestamp, updatedAt: timestamp },
      { id: "SHT-2403", title: "Reboot perangkat jaringan", description: "Reboot terjadwal perangkat cadangan.", client: "PT WPT", email: "admin@wpt.local", requesterId: "usr-admin", assignee: "Administrator WPT", priority: "Normal", status: "Selesai", location: "B-01-U22", createdAt: timestamp, updatedAt: timestamp }
    ],
    servers: [
      { id: "srv-1001", itemId: "itm-1001", customerEmail: "klien@wpt.local", customerId: "usr-client", hostname: "wpt-customer-prod-01", service: "Colocation", location: "A-03-U18", status: "Aktif" }
    ],
    invoices: [],
    approvals: [],
    arrivals: [],
    activity: [
      { id: "act-1", action: "Barang masuk dicatat", detail: "Dell PowerEdge R750 · A-03-U18", actor: "Administrator WPT", createdAt: timestamp },
      { id: "act-2", action: "Tiket baru dibuat", detail: "Pemasangan kabel fiber optik · SHT-2401", actor: "Nadia Putri", createdAt: timestamp },
      { id: "act-3", action: "Barang keluar dicatat", detail: "UPS APC Smart-UPS 1500 · Gudang", actor: "Maya Lestari", createdAt: timestamp },
      { id: "act-4", action: "Tiket diselesaikan", detail: "Reboot perangkat jaringan · SHT-2403", actor: "Administrator WPT", createdAt: timestamp }
    ]
  };
}

function createProductionBootstrapData() {
  if (!config.adminEmail || !config.adminPassword || config.adminPassword.length < 8) {
    throw new Error("Produksi memerlukan ADMIN_EMAIL dan ADMIN_PASSWORD (minimal 8 karakter) untuk admin pertama.");
  }
  return {
    users: [{
      id: crypto.randomUUID(),
      name: "Administrator",
      email: config.adminEmail.toLowerCase(),
      role: "admin",
      passwordHash: hashPassword(config.adminPassword)
    }],
    items: [],
    cabinets: [],
    tickets: [],
    servers: [],
    invoices: [],
    approvals: [],
    arrivals: [],
    activity: []
  };
}

function initialize() {
  fs.mkdirSync(path.dirname(config.dataFile), { recursive: true });
  if (fs.existsSync(config.dataFile)) {
    const data = JSON.parse(fs.readFileSync(config.dataFile, "utf8"));
    if (!Array.isArray(data.users) || !Array.isArray(data.items) || !Array.isArray(data.cabinets) || !Array.isArray(data.tickets) || !Array.isArray(data.activity)) {
      throw new Error("Struktur data portal tidak valid. Periksa file DATA_FILE.");
    }
    let migrated = false;
    for (const collection of ["servers", "invoices", "approvals"]) {
      if (!Array.isArray(data[collection])) {
        data[collection] = collection === "servers"
          ? data.items
            .filter((item) => item.email === "klien@wpt.local" && item.direction === "Masuk" && item.status === "Tersimpan")
            .map((item, index) => ({
              id: `srv-migrated-${index + 1}`,
              itemId: item.id,
              customerEmail: item.email,
              hostname: `wpt-customer-${String(index + 1).padStart(2, "0")}`,
              service: "Colocation",
              location: item.location,
              status: "Aktif"
            }))
          : [];
        migrated = true;
      }
    }
    if (!Array.isArray(data.arrivals)) {
      data.arrivals = [];
      migrated = true;
    }
    for (const user of data.users) {
      if (user.role === "technician") {
        user.role = "admin";
        migrated = true;
      }
      if (!Number.isInteger(user.authVersion) || user.authVersion < 0) {
        user.authVersion = 0;
        migrated = true;
      }
      if (user.role === "client" && !user.permissions) {
        user.permissions = user.accountType === "staff"
          ? Object.fromEntries(Object.keys(defaultClientPermissions).map((permission) => [permission, false]))
          : { ...defaultClientPermissions };
        migrated = true;
      }
      if (user.role === "client") {
        if (!user.accountType) {
          user.accountType = "primary";
          migrated = true;
        }
        if (user.accountType === "primary" && user.customerId !== user.id) {
          user.customerId = user.id;
          migrated = true;
        }
        if (!["primary", "staff"].includes(user.accountType)) {
          throw new Error(`Jenis akun customer ${user.email} tidak valid.`);
        }
        if (user.accountType === "staff" && !data.users.some((entry) =>
          entry.id === user.customerId && entry.role === "client" && entry.accountType === "primary"
        )) {
          throw new Error(`Akun staff customer ${user.email} tidak memiliki akun induk yang valid.`);
        }
        const defaults = user.accountType === "staff"
          ? Object.fromEntries(Object.keys(defaultClientPermissions).map((permission) => [permission, false]))
          : defaultClientPermissions;
        const permissions = { ...defaults, ...user.permissions };
        if (Object.keys(defaultClientPermissions).some((permission) => permissions[permission] !== user.permissions?.[permission])) {
          user.permissions = permissions;
          migrated = true;
        }
      } else {
        if (user.accountType || user.customerId) {
          delete user.accountType;
          delete user.customerId;
          migrated = true;
        }
      }
      if (user.role !== "client" && user.permissions) {
        delete user.permissions;
        migrated = true;
      }
      if (user.role === "client" && user.accountStatus !== undefined && !["pending", "active", "rejected"].includes(user.accountStatus)) {
        throw new Error(`Status akun customer ${user.email} tidak valid.`);
      }
    }
    const getOwner = (user) => {
      if (!user || user.role !== "client") return null;
      return user.accountType === "staff"
        ? data.users.find((entry) => entry.id === user.customerId && entry.role === "client" && entry.accountType === "primary") || null
        : user;
    };
    const getOwnerByEmail = (email) => data.users.find((user) =>
      user.role === "client" && user.accountType === "primary" && user.email.toLowerCase() === String(email || "").toLowerCase()
    ) || null;
    for (const item of data.items) {
      const owner = getOwnerByEmail(item.email);
      if (item.customerId !== (owner?.id || null)) {
        item.customerId = owner?.id || null;
        migrated = true;
      }
    }
    for (const server of data.servers) {
      const owner = getOwnerByEmail(server.customerEmail);
      if (server.customerId !== (owner?.id || null)) {
        server.customerId = owner?.id || null;
        migrated = true;
      }
    }
    for (const ticket of data.tickets) {
      const requester = data.users.find((user) => user.id === ticket.requesterId);
      const owner = getOwner(requester) || getOwnerByEmail(ticket.email);
      if (ticket.customerId !== (owner?.id || null)) {
        ticket.customerId = owner?.id || null;
        migrated = true;
      }
    }
    for (const invoice of data.invoices) {
      const owner = getOwnerByEmail(invoice.customerEmail);
      if (invoice.customerId !== (owner?.id || null)) {
        invoice.customerId = owner?.id || null;
        migrated = true;
      }
    }
    for (const arrival of data.arrivals) {
      if (typeof arrival.customerId !== "string") continue;
      const owner = data.users.find((user) => user.id === arrival.customerId && user.role === "client");
      if (owner?.accountType === "staff") {
        arrival.customerId = owner.customerId;
        migrated = true;
      }
    }
    if (migrated) persist(data);
    return data;
  }

  if (config.isProduction) {
    const data = createProductionBootstrapData();
    persist(data);
    return data;
  }
  const data = createSeedData();
  persist(data);
  return data;
}

function persist(data) {
  const tempFile = `${config.dataFile}.${process.pid}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tempFile, config.dataFile);
}

const data = initialize();

function save() {
  persist(data);
}

function publicUser(user) {
  const { passwordHash, authVersion, ...safeUser } = user;
  return safeUser.role === "client"
    ? { ...safeUser, permissions: getEffectiveClientPermissions(user) }
    : safeUser;
}

function getCustomerOwner(user) {
  if (!user || user.role !== "client") return null;
  if (user.accountType !== "staff") return user;
  return data.users.find((entry) => entry.id === user.customerId && entry.role === "client" && entry.accountType !== "staff") || null;
}

function isCustomerActive(user) {
  return Boolean(user && user.role === "client" && !["pending", "rejected"].includes(user.accountStatus));
}

function getCustomerId(user) {
  return getCustomerOwner(user)?.id || null;
}

function getCustomerEmail(user) {
  return getCustomerOwner(user)?.email || null;
}

function getEffectiveClientPermissions(user) {
  const isStaff = user.accountType === "staff";
  const defaults = isStaff
    ? Object.fromEntries(Object.keys(defaultClientPermissions).map((permission) => [permission, false]))
    : defaultClientPermissions;
  const permissions = { ...defaults, ...user.permissions };
  if (!isStaff) return permissions;
  const owner = getCustomerOwner(user);
  const ownerPermissions = owner ? { ...defaultClientPermissions, ...owner.permissions } : {};
  return Object.fromEntries(Object.keys(defaultClientPermissions).map((permission) => [
    permission,
    permission !== "manageStaff" && permissions[permission] === true && ownerPermissions[permission] === true
  ]));
}

function addActivity(action, detail, actor) {
  data.activity.unshift({
    id: crypto.randomUUID(),
    action,
    detail,
    actor,
    createdAt: now()
  });
  data.activity = data.activity.slice(0, 100);
}

module.exports = {
  data,
  save,
  hashPassword,
  verifyPassword,
  publicUser,
  addActivity,
  now,
  defaultClientPermissions,
  getCustomerOwner,
  isCustomerActive,
  getCustomerId,
  getCustomerEmail,
  getEffectiveClientPermissions
};
