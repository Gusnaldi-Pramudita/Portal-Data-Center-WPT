const crypto = require("node:crypto");
const { data, addActivity, save, now, getCustomerId, getCustomerOwner } = require("../models/store");
const { sendCustomerEmail } = require("../services/emailService");

function listInternal(req, res) {
  res.json(data.arrivals);
}

function listCustomer(req, res) {
  res.json(data.arrivals.filter((arrival) => arrival.customerId === getCustomerId(req.session.user)));
}

async function create(req, res) {
  const visitorName = String(req.body.visitorName || "").trim();
  const visitorCompany = String(req.body.visitorCompany || "").trim();
  const visitorEmail = String(req.body.visitorEmail || "").trim().toLowerCase();
  const visitorPhone = String(req.body.visitorPhone || "").trim();
  const visitAt = parseJakartaDateTime(req.body.visitAt);
  const location = String(req.body.location || "").trim();
  const purpose = String(req.body.purpose || "").trim();
  const equipment = String(req.body.equipment || "").trim();
  const notes = String(req.body.notes || "").trim();
  const companionNames = String(req.body.companionNames || "").trim();
  const durationHours = Number(req.body.durationHours);
  const visitorCount = Number(req.body.visitorCount);

  if (!visitorName || visitorName.length > 100) return res.status(400).json({ error: "Nama pengunjung wajib diisi (maksimal 100 karakter)." });
  if (!visitorCompany || visitorCompany.length > 120) return res.status(400).json({ error: "Perusahaan pengunjung wajib diisi (maksimal 120 karakter)." });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(visitorEmail) || visitorEmail.length > 254) return res.status(400).json({ error: "Email pengunjung tidak valid." });
  if (!/^[+\d][\d\s().-]{7,19}$/.test(visitorPhone)) return res.status(400).json({ error: "Nomor telepon pengunjung tidak valid." });
  if (!visitAt || visitAt.getTime() <= Date.now()) return res.status(400).json({ error: "Tanggal dan waktu kedatangan harus valid dan berada di masa mendatang (WIB)." });
  if (!location || location.length > 120 || !purpose || purpose.length > 500) return res.status(400).json({ error: "Lokasi dan tujuan kedatangan wajib diisi." });
  if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 12) return res.status(400).json({ error: "Durasi kunjungan harus antara 1 sampai 12 jam." });
  if (!Number.isInteger(visitorCount) || visitorCount < 1 || visitorCount > 20) return res.status(400).json({ error: "Jumlah pengunjung harus antara 1 sampai 20 orang." });
  if (equipment.length > 500 || notes.length > 500 || companionNames.length > 500) return res.status(400).json({ error: "Kebutuhan, catatan, dan nama pengunjung tambahan maksimal 500 karakter." });
  const companions = companionNames.split(/[\n,]+/).map((name) => name.trim()).filter(Boolean);
  if (companions.length !== visitorCount - 1) return res.status(400).json({ error: "Cantumkan nama lengkap seluruh pengunjung tambahan sesuai jumlah pengunjung." });
  if (companions.some((name) => name.length > 100)) return res.status(400).json({ error: "Nama setiap pengunjung tambahan maksimal 100 karakter." });

  const customer = getCustomerOwner(req.session.user);
  const arrival = {
    id: `ARR-${visitAt.toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
    customerId: customer.id,
    customerName: customer.name,
    customerEmail: customer.email,
    requesterId: req.session.user.id,
    requesterName: req.session.user.name,
    requesterEmail: req.session.user.email,
    visitorName,
    visitorCompany,
    visitorEmail,
    visitorPhone,
    visitAt: visitAt.toISOString(),
    durationHours,
    visitorCount,
    companionNames: companions,
    location,
    purpose,
    equipment,
    notes,
    status: "Menunggu",
    createdAt: now(),
    reviewedAt: null,
    completedAt: null
  };
  data.arrivals.unshift(arrival);
  addActivity("Permintaan kedatangan diajukan", `${arrival.id} · ${arrival.customerName}`, req.session.user.name);
  save();
  const notification = await sendCustomerEmail(
    customer.email,
    `Permintaan kedatangan diterima · ${arrival.id}`,
    `Permintaan kunjungan Data Center Anda telah diterima dan menunggu review Admin WPT.\n\nReferensi: ${arrival.id}\nPengunjung: ${arrival.visitorName} (${arrival.visitorCompany})\nJadwal: ${arrival.visitAt}\nLokasi: ${arrival.location}\nTujuan: ${arrival.purpose}`
  );
  res.status(201).json({ arrival, notification });
}

async function review(req, res) {
  const arrival = data.arrivals.find((entry) => entry.id === req.params.id);
  if (!arrival) return res.status(404).json({ error: "Permintaan kedatangan tidak ditemukan." });
  const decision = req.body.status;
  const note = req.body.reviewNote === undefined ? "" : String(req.body.reviewNote).trim();
  if (!["Disetujui", "Ditolak", "Selesai"].includes(decision)) return res.status(400).json({ error: "Status permintaan kedatangan tidak valid." });
  if (note.length > 500) return res.status(400).json({ error: "Catatan review maksimal 500 karakter." });
  if (arrival.status === "Menunggu" && !["Disetujui", "Ditolak"].includes(decision)) {
    return res.status(409).json({ error: "Permintaan menunggu harus disetujui atau ditolak terlebih dahulu." });
  }
  if (arrival.status === "Disetujui" && decision !== "Selesai") {
    return res.status(409).json({ error: "Kunjungan yang disetujui hanya dapat ditandai selesai." });
  }
  if (arrival.status !== "Menunggu" && arrival.status !== "Disetujui") {
    return res.status(409).json({ error: "Permintaan ini sudah ditutup." });
  }

  arrival.status = decision;
  arrival.reviewNote = note;
  arrival.reviewer = req.session.user.name;
  if (decision === "Disetujui" || decision === "Ditolak") arrival.reviewedAt = now();
  if (decision === "Selesai") arrival.completedAt = now();
  addActivity(`Kedatangan ${decision.toLowerCase()}`, `${arrival.id} · ${arrival.customerName}`, req.session.user.name);
  save();
  const notification = await sendCustomerEmail(
    arrival.customerEmail || arrival.requesterEmail,
    `Status kedatangan ${arrival.id} · ${decision}`,
    `Status permintaan kedatangan Anda berubah menjadi ${decision}.\n\nReferensi: ${arrival.id}\nPengunjung: ${arrival.visitorName} (${arrival.visitorCompany})\nJadwal: ${arrival.visitAt}\nLokasi: ${arrival.location}\nCatatan Admin WPT: ${note || "Tidak ada catatan"}\nDiperbarui oleh: ${req.session.user.name}`
  );
  res.json({ arrival, notification });
}

function parseJakartaDateTime(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) return null;
  const [date, time] = match[1].split("T");
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const second = Number(match[2] || 0);
  const localDate = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    localDate.getUTCFullYear() !== year ||
    localDate.getUTCMonth() !== month - 1 ||
    localDate.getUTCDate() !== day ||
    localDate.getUTCHours() !== hour ||
    localDate.getUTCMinutes() !== minute
  ) return null;
  const parsed = new Date(`${match[1]}:${match[2] || "00"}+07:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

module.exports = { listInternal, listCustomer, create, review };
