const crypto = require("node:crypto");
const { data, addActivity, save, now, getCustomerId, getCustomerOwner } = require("../models/store");
const { sendCustomerEmail, sendReport } = require("../services/emailService");

function visibleTickets(req) {
  return req.session.user.role === "client"
    ? data.tickets.filter((ticket) => ticket.customerId === getCustomerId(req.session.user))
    : data.tickets;
}

function listTickets(req, res) {
  res.json(visibleTickets(req));
}

async function createTicket(req, res) {
  const { title, description, location, priority } = req.body;
  if (![title, description, location].every((value) => typeof value === "string" && value.trim())) {
    return res.status(400).json({ error: "Judul, deskripsi, dan lokasi wajib diisi." });
  }
  if (!["Normal", "Tinggi", "Kritis"].includes(priority)) return res.status(400).json({ error: "Prioritas tiket tidak valid." });

  const customer = req.session.user.role === "client" ? getCustomerOwner(req.session.user) : null;
  const ticket = {
    id: `SHT-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
    title: title.trim(),
    description: description.trim(),
    client: customer?.name || "PT WPT",
    email: customer?.email || req.session.user.email,
    requesterId: req.session.user.id,
    requesterName: req.session.user.name,
    requesterEmail: req.session.user.email,
    customerId: customer?.id || null,
    assignee: "Belum ditugaskan",
    priority,
    status: "Menunggu",
    location: location.trim(),
    createdAt: now(),
    updatedAt: now()
  };
  data.tickets.unshift(ticket);
  addActivity("Tiket Smart Hands dibuat", `${ticket.title} · ${ticket.id}`, req.session.user.name);
  save();
  const notification = customer ? await sendCustomerEmail(
    customer.email,
    `Request Smart Hands diterima · ${ticket.id}`,
    `Request Smart Hands Anda telah diterima oleh tim WPT.\n\nReferensi: ${ticket.id}\nLayanan: ${ticket.title}\nLokasi: ${ticket.location}\nPrioritas: ${ticket.priority}\nStatus: ${ticket.status}\nPemohon: ${ticket.requesterName}`
  ) : null;
  res.status(201).json({ ticket, notification });
}

async function updateTicket(req, res) {
  const ticket = data.tickets.find((entry) => entry.id === req.params.id);
  if (!ticket) return res.status(404).json({ error: "Tiket tidak ditemukan." });
  const { status, assignee } = req.body;
  if (status && !["Menunggu", "Dalam proses", "Selesai"].includes(status)) return res.status(400).json({ error: "Status tiket tidak valid." });
  if (assignee !== undefined && (typeof assignee !== "string" || !assignee.trim())) return res.status(400).json({ error: "Nama PIC WPT tidak valid." });
  if (assignee !== undefined && assignee.trim() !== "Belum ditugaskan" && !data.users.some((user) => user.role === "admin" && user.name === assignee.trim())) {
    return res.status(400).json({ error: "PIC tiket harus berupa akun Admin WPT yang terdaftar." });
  }
  const previousStatus = ticket.status;
  const previousAssignee = ticket.assignee;
  const isNewCompletion = status === "Selesai" && ticket.status !== "Selesai";
  const customer = ticket.customerId
    ? data.users.find((user) => user.id === ticket.customerId && user.role === "client" && user.accountType !== "staff")
    : null;
  if (customer) ticket.email = customer.email;
  if (status) ticket.status = status;
  if (assignee !== undefined) ticket.assignee = assignee.trim();
  ticket.updatedAt = now();
  addActivity("Tiket diperbarui", `${ticket.id} · ${ticket.status}${ticket.assignee !== "Belum ditugaskan" ? ` · ${ticket.assignee}` : ""}`, req.session.user.name);
  save();

  if (isNewCompletion) {
    try {
      const report = await sendReport("ticket", ticket);
      return res.json({ ticket, report });
    } catch (error) {
      console.error("PDF Smart Hands gagal dibuat:", error.message);
      return res.json({ ticket, report: { pdfCreated: false, emailed: false, message: "Tiket selesai, tetapi PDF gagal dibuat. Periksa log server." } });
    }
  }
  const changed = previousStatus !== ticket.status || previousAssignee !== ticket.assignee;
  const notification = changed && customer ? await sendCustomerEmail(
    customer.email,
    `Update Smart Hands ${ticket.id} · ${ticket.status}`,
    `Ada pembaruan pada request Smart Hands Anda.\n\nReferensi: ${ticket.id}\nLayanan: ${ticket.title}\nStatus: ${ticket.status}\nPIC WPT: ${ticket.assignee}\nLokasi: ${ticket.location}\nDiperbarui oleh: ${req.session.user.name}\nWaktu: ${ticket.updatedAt}`
  ) : null;
  res.json({ ticket, ...(notification ? { notification } : {}) });
}

module.exports = { listTickets, createTicket, updateTicket };
