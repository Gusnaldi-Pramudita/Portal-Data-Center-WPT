const crypto = require("node:crypto");
const { data, verifyPassword, hashPassword, publicUser, addActivity, save, defaultClientPermissions, getCustomerOwner, isCustomerActive, now } = require("../models/store");
const config = require("../config/env");
const { sendCustomerEmail } = require("../services/emailService");
const { rotateCsrfToken } = require("../middlewares/csrf");

async function login(req, res) {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = req.body.password;
  const user = data.users.find((entry) => entry.email.toLowerCase() === email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ error: "Email atau kata sandi tidak sesuai." });
  }
  const customerOwner = user.role === "client" ? getCustomerOwner(user) : null;
  if (user.role === "client" && (!isCustomerActive(user) || !isCustomerActive(customerOwner))) {
    const rejected = user.accountStatus === "rejected" || customerOwner?.accountStatus === "rejected";
    return res.status(403).json({
      error: rejected
        ? "Permohonan akun belum disetujui. Hubungi tim WPT untuk informasi lebih lanjut."
        : "Permohonan akun masih menunggu persetujuan Admin WPT."
    });
  }
  req.session.regenerate((error) => {
    if (error) return res.status(500).json({ error: "Sesi tidak dapat dibuat. Silakan coba kembali." });
    req.session.user = publicUser(user);
    req.session.authVersion = user.authVersion || 0;
    rotateCsrfToken(req);
    addActivity("Pengguna masuk", "Sesi portal dimulai", user.name);
    save();
    return res.json({ user: req.session.user });
  });
}

function logout(req, res, next) {
  const actor = req.session.user && req.session.user.name;
  if (actor) {
    addActivity("Pengguna keluar", "Sesi portal diakhiri", actor);
    save();
  }
  delete req.session.csrfToken;
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie("wpt.sid");
    res.json({ ok: true });
  });
}

function current(req, res, next) {
  const account = req.session.user && data.users.find((user) => user.id === req.session.user.id);
  const owner = account?.role === "client" ? getCustomerOwner(account) : null;
  const accountIsActive = !account || account.role !== "client" || (isCustomerActive(account) && isCustomerActive(owner));
  const sessionIsCurrent = account && accountIsActive && req.session.authVersion === (account.authVersion || 0);
  const user = sessionIsCurrent ? publicUser(account) : null;
  if (req.session.user && !user) {
    return req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie("wpt.sid");
      res.json({ user: null, demoEnabled: !config.isProduction });
    });
  }
  if (user) req.session.user = user;
  res.json({ user, demoEnabled: !config.isProduction });
}

function listUsers(req, res) {
  res.json(data.users.map((user) => ({
    ...publicUser(user),
    customerName: user.role === "client" ? getCustomerOwner(user)?.name || null : null
  })));
}

function listCustomers(req, res) {
  res.json(data.users.filter((user) => user.role === "client" && user.accountType !== "staff" && isCustomerActive(user)).map(publicUser));
}

async function register(req, res) {
  const name = String(req.body.name || "").trim();
  const company = String(req.body.company || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = req.body.password;
  if (!name || name.length > 100 || !company || company.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return res.status(400).json({ error: "Nama, perusahaan, dan alamat email yang valid wajib diisi." });
  }
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: "Kata sandi harus memiliki 8 sampai 128 karakter." });
  }

  const existing = data.users.find((user) => user.email.toLowerCase() === email);
  const permissions = Object.fromEntries(Object.keys(defaultClientPermissions).map((key) => [key, false]));
  if (existing) {
    if (existing.role !== "client" || existing.accountType !== "primary" || existing.accountStatus !== "rejected") {
      return res.status(409).json({ error: "Email tersebut sudah terdaftar. Silakan masuk atau hubungi tim WPT." });
    }
    existing.name = name;
    existing.company = company;
    existing.passwordHash = hashPassword(password);
    existing.accountStatus = "pending";
    existing.requestedAt = now();
    existing.authVersion = (existing.authVersion || 0) + 1;
    existing.permissions = permissions;
    addActivity("Permohonan customer diajukan ulang", `${company} · ${email}`, name);
    save();
    const notification = await sendCustomerEmail(
      email,
      "Permohonan akun customer WPT diajukan ulang",
      `Permohonan akun portal untuk ${company} telah diajukan ulang dan menunggu persetujuan Admin WPT. Anda akan menerima pemberitahuan email setelah status atau izin akun berubah.`
    );
    return res.status(202).json({ message: "Permohonan diterima dan menunggu persetujuan Admin WPT.", notification });
  }

  const id = crypto.randomUUID();
  const user = {
    id,
    name,
    company,
    email,
    role: "client",
    accountType: "primary",
    customerId: id,
    accountStatus: "pending",
    requestedAt: now(),
    passwordHash: hashPassword(password),
    authVersion: 0,
    permissions
  };
  data.users.push(user);
  addActivity("Permohonan akun customer", `${company} · ${email}`, name);
  save();
  const notification = await sendCustomerEmail(
    email,
    "Permohonan akun customer WPT diterima",
    `Permohonan akun portal untuk ${company} telah diterima dan menunggu persetujuan Admin WPT. Anda akan menerima pemberitahuan email setelah status atau izin akun berubah.`
  );
  res.status(201).json({ message: "Permohonan diterima dan menunggu persetujuan Admin WPT.", notification });
}

async function createUser(req, res) {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const company = String(req.body.company || "").trim();
  const password = req.body.password;
  const role = req.body.role;
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Nama dan alamat email yang valid wajib diisi." });
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: "Kata sandi harus memiliki 8 sampai 128 karakter." });
  }
  if (!["admin", "client"].includes(role)) return res.status(400).json({ error: "Role tidak valid." });
  if (role === "client" && (!company || company.length > 160)) return res.status(400).json({ error: "Nama perusahaan customer wajib diisi (maksimal 160 karakter)." });
  if (data.users.some((user) => user.email.toLowerCase() === email)) return res.status(409).json({ error: "Email tersebut sudah terdaftar." });

  const permissions = role === "client" ? parsePermissions(req.body.permissions) : undefined;
  if (permissions === null) return res.status(400).json({ error: "Pengaturan izin customer tidak valid." });
  const id = crypto.randomUUID();
  const user = {
    id,
    name,
    email,
    role,
    passwordHash: hashPassword(password),
    authVersion: 0,
    ...(role === "client" ? { accountType: "primary", customerId: id, accountStatus: "active", company } : {}),
    ...(permissions ? { permissions } : {})
  };
  data.users.push(user);
  addActivity("Akun dibuat", `${name} · ${role}`, req.session.user.name);
  save();
  const notification = role === "client" ? await sendCustomerEmail(
    email,
    "Akun portal customer WPT dibuat",
    `Akun customer untuk ${company} telah dibuat oleh Admin WPT dan dapat digunakan untuk masuk ke portal.\n\nEmail login: ${email}\nAkses modul diatur oleh Admin WPT. Kata sandi awal diberikan secara terpisah dan tidak dicantumkan dalam email ini.`
  ) : null;
  res.status(201).json({ user: publicUser(user), ...(notification ? { notification } : {}) });
}

async function updateUser(req, res) {
  const user = data.users.find((entry) => entry.id === req.params.id);
  if (!user) return res.status(404).json({ error: "Akun tidak ditemukan." });

  const previousOwner = getCustomerOwner(user);
  const previousName = user.name;
  const name = req.body.name === undefined ? user.name : String(req.body.name).trim();
  const email = req.body.email === undefined ? user.email : String(req.body.email).trim().toLowerCase();
  const role = req.body.role === undefined ? user.role : req.body.role;
  const company = req.body.company === undefined ? String(user.company || "").trim() : String(req.body.company).trim();
  const previousStatus = user.role === "client" ? user.accountStatus || "active" : null;
  const accountStatus = role === "client"
    ? (req.body.accountStatus === undefined ? user.accountStatus || "active" : req.body.accountStatus)
    : undefined;
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Nama dan alamat email yang valid wajib diisi." });
  if (email !== user.email.toLowerCase()) return res.status(400).json({ error: "Email login tidak dapat diubah setelah akun dibuat." });
  if (!["admin", "client"].includes(role)) return res.status(400).json({ error: "Role tidak valid." });
  if (role === "client" && (company.length > 160 || (user.role !== "client" && !company))) {
    return res.status(400).json({ error: "Nama perusahaan customer wajib diisi (maksimal 160 karakter)." });
  }
  if (role === "client" && !["pending", "active", "rejected"].includes(accountStatus)) return res.status(400).json({ error: "Status akun customer tidak valid." });
  if (data.users.some((entry) => entry.id !== user.id && entry.email.toLowerCase() === email)) {
    return res.status(409).json({ error: "Email tersebut sudah terdaftar." });
  }
  if (user.id === req.session.user.id && role !== "admin") {
    return res.status(400).json({ error: "Anda tidak dapat mengubah role akun administrator yang sedang digunakan." });
  }
  if (role !== "client" && user.accountType === "primary" && data.users.some((entry) =>
    entry.role === "client" && entry.accountType === "staff" && entry.customerId === user.id
  )) {
    return res.status(409).json({ error: "Akun customer masih memiliki staff terdaftar. Kelola akun staff sebelum mengubah jenis akun ini." });
  }
  if (req.body.password !== undefined && (typeof req.body.password !== "string" || req.body.password.length < 8 || req.body.password.length > 128)) {
    return res.status(400).json({ error: "Kata sandi harus memiliki 8 sampai 128 karakter." });
  }

  let permissions;
  if (role === "client") {
    permissions = req.body.permissions === undefined && user.role === "client"
      ? { ...defaultClientPermissions, ...user.permissions }
      : parsePermissions(req.body.permissions);
    if (permissions === null) return res.status(400).json({ error: "Pengaturan izin customer tidak valid." });
    if (user.accountStatus === "pending" && accountStatus === "active" && !Object.values(permissions).some(Boolean)) {
      return res.status(400).json({ error: "Aktifkan setidaknya satu izin sebelum menyetujui akun customer." });
    }
  }

  const previousRole = user.role;
  const previousPermissions = { ...(user.permissions || {}) };
  user.name = name;
  user.email = email;
  if (req.body.password !== undefined) {
    user.passwordHash = hashPassword(req.body.password);
  }
  const accountStatusChanged = previousRole === "client" && previousStatus !== accountStatus;
  if (req.body.password !== undefined || role !== previousRole || accountStatusChanged) {
    user.authVersion = (user.authVersion || 0) + 1;
  }
  user.role = role;
  if (role === "client") {
    if (previousRole !== "client") {
      user.accountType = "primary";
      user.customerId = user.id;
    }
    if (permissions) user.permissions = permissions;
    user.accountStatus = accountStatus;
    if (company) user.company = company;
  } else {
    delete user.permissions;
    delete user.accountType;
    delete user.customerId;
    delete user.accountStatus;
    delete user.company;
  }
  const statusAction = accountStatusChanged
    ? accountStatus === "active" ? "Permohonan customer disetujui" : accountStatus === "rejected" ? "Permohonan customer ditolak" : "Status akun customer diperbarui"
    : "Akun diperbarui";
  addActivity(statusAction, `${name} · ${role}`, req.session.user.name);
  if (user.id === req.session.user.id) {
    req.session.user = publicUser(user);
    req.session.authVersion = user.authVersion || 0;
  }
  save();
  const permissionChanged = role === "client" && Object.keys(defaultClientPermissions).some((key) =>
    previousPermissions[key] !== permissions[key]
  );
  const accountChanged = previousRole === "client" && role === "client" && (
    accountStatusChanged || permissionChanged || req.body.password !== undefined || previousName !== name
  );
  let notification;
  if (accountChanged) {
    const customer = getCustomerOwner(user);
    const recipients = user.accountType === "staff"
      ? [customer?.email, user.email]
      : [user.email];
    const subject = accountStatusChanged
      ? accountStatus === "active" ? "Akun customer WPT disetujui" : accountStatus === "rejected" ? "Status permohonan akun WPT diperbarui" : "Status akun customer WPT diperbarui"
      : permissionChanged ? "Izin portal customer WPT diperbarui" : previousName !== name ? "Profil akun portal customer diperbarui" : "Kata sandi akun portal customer diperbarui";
    notification = await sendCustomerEmail(
      recipients,
      subject,
      accountStatusChanged
        ? `Status akun ${user.company || user.name} telah diperbarui menjadi ${accountStatus} oleh Admin WPT. ${accountStatus === "active" ? "Anda sekarang dapat masuk ke portal menggunakan kata sandi yang telah didaftarkan." : "Hubungi tim WPT jika memerlukan bantuan."}`
        : permissionChanged
          ? `Izin akses portal untuk akun ${user.email} telah diperbarui oleh Admin WPT. Silakan masuk kembali untuk melihat modul yang tersedia.`
          : previousName !== name
            ? `Profil akun portal customer Anda telah diperbarui menjadi ${name} oleh Admin WPT.`
            : `Kata sandi akun ${user.email} telah diubah oleh Admin WPT. Jika Anda tidak mengharapkan perubahan ini, segera hubungi tim WPT.`
    );
  } else if (previousOwner && previousRole === "client" && role !== "client") {
    notification = await sendCustomerEmail(
      [previousOwner.email, user.email],
      "Perubahan akun portal customer WPT",
      `Akun ${user.email} telah diperbarui oleh Admin WPT. Hubungi tim WPT apabila Anda tidak mengenali perubahan ini.`
    );
  }
  res.json({ user: publicUser(user), ...(notification ? { notification } : {}) });
}

function parsePermissions(value) {
  if (value === undefined) return { ...defaultClientPermissions };
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const keys = Object.keys(defaultClientPermissions);
  if (Object.keys(value).some((key) => !keys.includes(key)) || keys.some((key) => typeof value[key] !== "boolean")) return null;
  return Object.fromEntries(keys.map((key) => [key, value[key]]));
}

module.exports = { login, logout, current, listUsers, listCustomers, register, createUser, updateUser };
