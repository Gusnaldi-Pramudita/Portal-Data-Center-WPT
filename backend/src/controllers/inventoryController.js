const crypto = require("node:crypto");
const { data, addActivity, save, now, getCustomerId, getCustomerOwner, isCustomerActive } = require("../models/store");
const { sendCustomerEmail, sendReport } = require("../services/emailService");

function listItems(req, res) {
  let items = req.session.user.role === "client"
    ? data.items.filter((item) => item.customerId === getCustomerId(req.session.user))
    : data.items;
  if (req.session.user.role !== "client" && req.query.owner === "wpt") {
    items = items.filter((item) => !item.customerId);
  } else if (req.session.user.role !== "client" && req.query.owner === "client") {
    items = items.filter((item) => Boolean(item.customerId));
  } else if (req.session.user.role !== "client" && req.query.owner) {
    return res.status(400).json({ error: "Kategori pemilik inventaris tidak valid." });
  }
  res.json(items.map((item) => ({
    ...item,
    approval: data.approvals.find((approval) => approval.relatedItemId === item.id) || null
  })));
}

function listCustomerItems(req, res) {
  const customerId = getCustomerId(req.session.user);
  res.json(data.items
    .filter((item) => item.customerId === customerId)
    .map((item) => ({
      ...item,
      approval: data.approvals.find((approval) => approval.relatedItemId === item.id) || null
    })));
}

async function requestCustomerItem(req, res) {
  const customer = getCustomerOwner(req.session.user);
  const direction = String(req.body.direction || "");
  const pic = String(req.body.pic || "").trim();
  const location = String(req.body.location || "").trim();
  const plannedDate = String(req.body.plannedDate || "");
  const notes = String(req.body.notes || "").trim();
  if (!["Masuk", "Keluar"].includes(direction)) return res.status(400).json({ error: "Pilih pergerakan barang masuk atau keluar." });
  if (!pic || pic.length > 100) return res.status(400).json({ error: "PIC customer wajib diisi (maksimal 100 karakter)." });
  if (!location || location.length > 120) return res.status(400).json({ error: "Lokasi atau tujuan barang wajib diisi (maksimal 120 karakter)." });
  if (!isValidPlannedDate(plannedDate)) return res.status(400).json({ error: "Tanggal rencana pergerakan barang tidak valid." });
  if (!notes || notes.length > 500) return res.status(400).json({ error: "Alasan pergerakan wajib diisi (maksimal 500 karakter)." });

  let name;
  let serial;
  let category;
  let storedItem = null;
  if (direction === "Masuk") {
    name = String(req.body.name || "").trim();
    serial = String(req.body.serial || "").trim();
    category = String(req.body.category || "").trim();
    if (!name || name.length > 160 || !serial || serial.length > 120) {
      return res.status(400).json({ error: "Nama perangkat dan serial number wajib diisi dengan batas karakter yang valid." });
    }
    if (!["Server", "Jaringan", "Daya", "Penyimpanan", "Lainnya"].includes(category)) {
      return res.status(400).json({ error: "Kategori perangkat tidak valid." });
    }
    const normalizedSerial = serial.toLowerCase();
    const duplicate = data.items.find((item) =>
      item.serial.toLowerCase() === normalizedSerial &&
      item.direction === "Masuk" &&
      ["Tersimpan", "Menunggu approval"].includes(item.status)
    );
    if (duplicate) return res.status(409).json({ error: "Serial number tersebut sudah tersimpan atau sedang menunggu persetujuan." });
  } else {
    storedItem = data.items.find((item) =>
      item.id === req.body.itemId &&
      item.customerId === customer.id &&
      item.direction === "Masuk" &&
      item.status === "Tersimpan"
    );
    if (!storedItem) return res.status(400).json({ error: "Pilih perangkat customer yang masih tersimpan di Data Center." });
    const pendingExit = data.approvals.some((approval) =>
      approval.storedItemId === storedItem.id && approval.status === "Menunggu"
    );
    if (pendingExit) return res.status(409).json({ error: "Perangkat tersebut sudah memiliki request barang keluar yang menunggu persetujuan." });
    name = storedItem.name;
    serial = storedItem.serial;
    category = storedItem.category;
  }

  const createdAt = now();
  const item = {
    id: `ITM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    direction,
    name,
    serial,
    category,
    location,
    ...(storedItem ? { sourceLocation: storedItem.location } : {}),
    pic,
    company: customer.company || customer.name,
    email: customer.email,
    customerId: customer.id,
    date: createdAt,
    requestedAt: createdAt,
    requestedBy: req.session.user.name,
    requesterId: req.session.user.id,
    plannedDate,
    notes,
    status: "Menunggu approval"
  };
  const approval = {
    id: `APR-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
    title: `Barang ${direction.toLowerCase()} customer · ${item.name}`,
    description: `${item.serial} · ${direction === "Masuk" ? `rencana masuk ke ${location}` : `dari ${item.sourceLocation} menuju ${location}`} pada ${plannedDate}. PIC customer: ${pic}. Alasan: ${notes}`,
    type: `Pergerakan barang ${direction.toLowerCase()} customer`,
    requester: req.session.user.name,
    requesterId: req.session.user.id,
    customerId: customer.id,
    customerName: customer.company || customer.name,
    customerEmail: customer.email,
    movementDirection: direction,
    status: "Menunggu",
    relatedItemId: item.id,
    storedItemId: storedItem?.id || null,
    createdAt,
    reviewedAt: null
  };
  item.approvalId = approval.id;
  data.approvals.unshift(approval);
  data.items.unshift(item);
  addActivity(`Request barang ${direction.toLowerCase()} customer`, `${approval.id} · ${item.name} · SN ${item.serial} · ${customer.company || customer.name}`, req.session.user.name);
  save();

  const notification = await sendCustomerEmail(
    customer.email,
    `Request barang ${direction.toLowerCase()} diterima · ${approval.id}`,
    `Permintaan pergerakan barang Anda telah diterima dan menunggu persetujuan Admin WPT.\n\nReferensi: ${approval.id}\nPerangkat: ${item.name}\nSerial number: ${item.serial}\nArah: Barang ${direction.toLowerCase()}\nTanggal rencana: ${plannedDate}\nLokasi/tujuan: ${location}\nPIC customer: ${pic}\nAlasan: ${notes}`
  );
  res.status(201).json({ item, approval, notification });
}

async function createItem(req, res) {
  const { direction, name, serial, category, location, pic } = req.body;
  const ownerType = req.body.ownerType || "legacy";
  let company = req.body.company;
  let email = req.body.email;
  let customer = null;
  if (ownerType === "wpt") {
    company = "PT WPT";
    email = req.session.user.email;
  } else if (ownerType === "client") {
    customer = data.users.find((user) =>
      user.id === req.body.clientId &&
      user.role === "client" &&
      user.accountType !== "staff" &&
      isCustomerActive(user)
    );
    if (!customer) return res.status(400).json({ error: "Akun customer pemilik aset tidak valid." });
  } else if (ownerType !== "legacy") {
    return res.status(400).json({ error: "Jenis pemilik inventaris tidak valid." });
  }

  if (!["Masuk", "Keluar"].includes(direction)) return res.status(400).json({ error: "Arah pergerakan barang tidak valid." });
  const commonFields = [name, serial, category, location, pic];
  const ownershipFields = ownerType === "client" ? [company] : ownerType === "legacy" ? [company, email] : [];
  if (![...commonFields, ...ownershipFields].every((value) => typeof value === "string" && value.trim())) {
    return res.status(400).json({ error: "Semua kolom pergerakan barang wajib diisi." });
  }

  if (ownerType === "client") {
    company = company.trim();
    customer = getCustomerOwner(customer);
    email = customer.email;
  } else if (ownerType === "legacy") {
    const enteredCustomer = data.users.find((user) => user.role === "client" && user.email.toLowerCase() === email.trim().toLowerCase());
    customer = getCustomerOwner(enteredCustomer);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Alamat email penerima tidak valid." });

  const normalizedSerial = serial.trim().toLowerCase();
  const storedItem = data.items.find((entry) => entry.serial.toLowerCase() === normalizedSerial && entry.direction === "Masuk" && entry.status === "Tersimpan");
  if (direction === "Masuk" && storedItem) return res.status(409).json({ error: "Serial number tersebut sudah tercatat berada di Data Center." });
  if (direction === "Keluar" && !storedItem) return res.status(400).json({ error: "Barang keluar harus memiliki serial number yang sedang tersimpan di Data Center." });
  if (direction === "Keluar" && (storedItem.customerId || null) !== (customer?.id || null)) {
    return res.status(400).json({ error: "Pemilik harus sesuai dengan pemilik perangkat yang tercatat." });
  }

  const createdAt = now();
  const item = {
    id: `ITM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    direction,
    name: name.trim(),
    serial: serial.trim(),
    category: category.trim(),
    location: location.trim(),
    pic: pic.trim(),
    company: company.trim(),
    email: email.trim(),
    customerId: customer?.id || null,
    date: createdAt,
    requestedAt: createdAt,
    requestedBy: req.session.user.name,
    requesterId: req.session.user.id,
    status: direction === "Masuk" ? "Tersimpan" : "Selesai"
  };
  if (direction === "Keluar") {
    item.status = "Menunggu approval";
    const approval = {
      id: `APR-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      title: `Barang keluar · ${item.name}`,
      description: `${item.serial} akan keluar dari ${storedItem.location}. ${item.pic} sebagai PIC.`,
      type: "Pergerakan barang keluar",
      requester: req.session.user.name,
      requesterId: req.session.user.id,
      status: "Menunggu",
      relatedItemId: item.id,
      storedItemId: storedItem.id,
      customerId: customer?.id || null,
      customerName: customer?.company || customer?.name || null,
      customerEmail: customer?.email || null,
      movementDirection: direction,
      createdAt,
      reviewedAt: null
    };
    item.approvalId = approval.id;
    data.approvals.unshift(approval);
    addActivity("Approval barang keluar diajukan", `${item.name} · ${approval.id}`, req.session.user.name);
  }
  data.items.unshift(item);
  if (direction === "Masuk" && category === "Server" && customer) {
    data.servers.unshift({
      id: `srv-${crypto.randomUUID().slice(0, 8)}`,
      itemId: item.id,
      customerEmail: customer.email.toLowerCase(),
      customerId: customer.id,
      hostname: `wpt-${serial.trim().toLowerCase().replace(/[^a-z0-9-]/g, "-")}`,
      service: "Colocation",
      location: item.location,
      status: "Aktif"
    });
  }
  addActivity(`Barang ${direction.toLowerCase()} dicatat`, `${item.name} · ${item.location}`, req.session.user.name);
  save();

  if (direction === "Keluar") {
    const notification = customer ? await sendCustomerEmail(
      customer.email,
      `Request barang keluar diterima · ${item.approvalId}`,
      `Tim WPT mengajukan pergerakan barang keluar untuk perusahaan Anda dan menunggu persetujuan.\n\nReferensi: ${item.approvalId}\nPerangkat: ${item.name}\nSerial number: ${item.serial}\nPIC customer: ${item.pic}`
    ) : null;
    return res.status(201).json({
      item,
      notification,
      report: { pdfCreated: false, emailed: false, message: "Pergerakan barang menunggu persetujuan administrator." }
    });
  }

  let report;
  try {
    report = await sendReport("inventory", item);
  } catch (error) {
    console.error("PDF pergerakan barang gagal dibuat:", error.message);
    report = { pdfCreated: false, emailed: false, message: "Barang tersimpan, tetapi PDF gagal dibuat. Periksa log server." };
  }
  res.status(201).json({ item, report });
}

function isValidPlannedDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00+07:00`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return false;
  const today = new Intl.DateTimeFormat("en", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date())
    .reduce((values, part) => ({ ...values, [part.type]: part.value }), {});
  return value >= `${today.year}-${today.month}-${today.day}`;
}

module.exports = { listItems, listCustomerItems, requestCustomerItem, createItem };
