const crypto = require("node:crypto");
const { data, hashPassword, publicUser, addActivity, save, getCustomerOwner, getEffectiveClientPermissions } = require("../models/store");
const { sendCustomerEmail } = require("../services/emailService");

const staffPermissionKeys = ["servers", "tickets", "requestSmartHands", "requestInventory", "invoices", "arrivalRequests"];

function list(req, res) {
  res.json(data.users
    .filter((user) => user.role === "client" && user.accountType === "staff" && user.customerId === req.session.user.id)
    .map(publicUser));
}

async function create(req, res) {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = req.body.password;
  const permissions = parseStaffPermissions(req.body.permissions);
  if (!name || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return res.status(400).json({ error: "Nama dan alamat email staff harus valid." });
  }
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: "Kata sandi harus memiliki 8 sampai 128 karakter." });
  }
  if (!permissions) return res.status(400).json({ error: "Pilih izin staff dengan format yang valid." });
  if (data.users.some((user) => user.email.toLowerCase() === email)) {
    return res.status(409).json({ error: "Email tersebut sudah terdaftar." });
  }
  if (!permissionsFitOwner(permissions, req.session.user)) {
    return res.status(403).json({ error: "Izin staff tidak boleh melebihi akses customer utama." });
  }

  const staff = {
    id: crypto.randomUUID(),
    name,
    email,
    role: "client",
    accountType: "staff",
    customerId: req.session.user.id,
    passwordHash: hashPassword(password),
    authVersion: 0,
    permissions
  };
  data.users.push(staff);
  addActivity("Staff customer dibuat", `${staff.name} · ${req.session.user.name}`, req.session.user.name);
  save();
  const owner = getCustomerOwner(req.session.user);
  const notification = await sendCustomerEmail(
    [owner.email, staff.email],
    "Akun staff customer dibuat",
    `Akun portal untuk ${staff.name} telah dibuat oleh ${owner.name}.\n\nEmail login: ${staff.email}\nIzin akses diatur oleh customer admin. Kata sandi awal diberikan secara terpisah dan tidak dicantumkan dalam email ini.`
  );
  res.status(201).json({ user: publicUser(staff), notification });
}

async function update(req, res) {
  const staff = data.users.find((user) =>
    user.id === req.params.id &&
    user.role === "client" &&
    user.accountType === "staff" &&
    user.customerId === req.session.user.id
  );
  if (!staff) return res.status(404).json({ error: "Akun staff tidak ditemukan." });

  const name = req.body.name === undefined ? staff.name : String(req.body.name).trim();
  if (!name || name.length > 100) return res.status(400).json({ error: "Nama staff wajib diisi (maksimal 100 karakter)." });
  if (req.body.password !== undefined && (typeof req.body.password !== "string" || req.body.password.length < 8 || req.body.password.length > 128)) {
    return res.status(400).json({ error: "Kata sandi harus memiliki 8 sampai 128 karakter." });
  }
  const permissions = req.body.permissions === undefined ? null : parseStaffPermissions(req.body.permissions);
  if (req.body.permissions !== undefined && !permissions) return res.status(400).json({ error: "Pengaturan izin staff tidak valid." });
  if (permissions && !permissionsFitOwner(permissions, req.session.user)) {
    return res.status(403).json({ error: "Izin staff tidak boleh melebihi akses customer utama." });
  }

  const previousName = staff.name;
  const previousPermissions = { ...(staff.permissions || {}) };
  const passwordChanged = req.body.password !== undefined;
  staff.name = name;
  if (req.body.password !== undefined) {
    staff.passwordHash = hashPassword(req.body.password);
    staff.authVersion = (staff.authVersion || 0) + 1;
  }
  if (permissions) staff.permissions = permissions;
  addActivity("Staff customer diperbarui", `${staff.name} · ${req.session.user.name}`, req.session.user.name);
  save();
  const owner = getCustomerOwner(req.session.user);
  const accessChanged = passwordChanged || previousName !== staff.name ||
    (permissions && staffPermissionKeys.some((key) => previousPermissions[key] !== permissions[key]));
  const notification = accessChanged ? await sendCustomerEmail(
    [owner.email, staff.email],
    "Perubahan akun staff customer",
    `Akun staff ${staff.name} diperbarui oleh customer admin ${owner.name}.\n\nEmail login: ${staff.email}\nPeriksa izin terbaru di portal customer. Jika kata sandi direset, informasi kata sandi diberikan secara terpisah dan tidak dicantumkan dalam email ini.`
  ) : null;
  res.json({ user: publicUser(staff), ...(notification ? { notification } : {}) });
}

function parseStaffPermissions(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== staffPermissionKeys.length || keys.some((key) => !staffPermissionKeys.includes(key))) return null;
  if (staffPermissionKeys.some((key) => typeof value[key] !== "boolean")) return null;
  return Object.fromEntries(staffPermissionKeys.map((key) => [key, value[key]]));
}

function permissionsFitOwner(permissions, owner) {
  const ownerPermissions = getEffectiveClientPermissions(owner);
  return staffPermissionKeys.every((key) => !permissions[key] || ownerPermissions[key] === true);
}

module.exports = { list, create, update };
