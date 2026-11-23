const crypto = require("node:crypto");
const fs = require("node:fs");
const config = require("../config/env");
const { data, addActivity, save, now, getCustomerId, getCustomerEmail, isCustomerActive } = require("../models/store");
const { createInvoicePdf, sendInvoice } = require("../services/invoiceService");
const { sendCustomerEmail } = require("../services/emailService");

function listInternal(req, res) {
  res.json(data.invoices);
}

function listCustomer(req, res) {
  const customerId = getCustomerId(req.session.user);
  const customerEmail = getCustomerEmail(req.session.user);
  res.json(data.invoices.filter((invoice) => invoice.customerId === customerId || invoice.customerEmail === customerEmail));
}

async function create(req, res) {
  const customerEmail = String(req.body.customerEmail || "").trim().toLowerCase();
  const description = String(req.body.description || "").trim();
  const amount = Number(req.body.amount);
  const dueDate = String(req.body.dueDate || "");
  const customer = data.users.find((user) =>
    user.role === "client" &&
    user.accountType !== "staff" &&
    isCustomerActive(user) &&
    user.email.toLowerCase() === customerEmail
  );
  if (!customer) return res.status(400).json({ error: "Pilih email customer yang terdaftar." });
  if (!description || description.length > 240) return res.status(400).json({ error: "Deskripsi wajib diisi (maksimal 240 karakter)." });
  if (!Number.isSafeInteger(amount) || amount <= 0) return res.status(400).json({ error: "Nominal invoice harus berupa angka rupiah positif." });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || Number.isNaN(Date.parse(`${dueDate}T00:00:00Z`))) return res.status(400).json({ error: "Tanggal jatuh tempo tidak valid." });

  const invoice = {
    id: `INV-${new Date().getFullYear()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
    customerId: customer.id,
    customerEmail,
    customerName: customer.name,
    description,
    amount,
    status: "Belum dibayar",
    issuedAt: now(),
    dueDate: new Date(`${dueDate}T00:00:00Z`).toISOString(),
    pdfPath: ""
  };
  try {
    invoice.pdfPath = await createInvoicePdf(invoice);
  } catch (error) {
    console.error("PDF invoice gagal dibuat:", error.message);
    return res.status(500).json({ error: "Invoice belum disimpan karena PDF gagal dibuat." });
  }

  data.invoices.unshift(invoice);
  addActivity("Invoice diterbitkan", `${invoice.id} · ${invoice.customerName}`, req.session.user.name);
  save();
  const delivery = await sendInvoice(invoice, invoice.pdfPath);
  res.status(201).json({ invoice, delivery });
}

async function updatePaymentStatus(req, res) {
  const invoice = data.invoices.find((entry) => entry.id === req.params.id);
  if (!invoice) return res.status(404).json({ error: "Invoice tidak ditemukan." });
  if (!["Belum dibayar", "Lunas"].includes(req.body.status)) {
    return res.status(400).json({ error: "Status pembayaran tidak valid." });
  }
  const previousStatus = invoice.status;
  const previousPaidAt = invoice.paidAt;
  invoice.status = req.body.status;
  invoice.paidAt = invoice.status === "Lunas" ? now() : null;
  try {
    invoice.pdfPath = await createInvoicePdf(invoice);
  } catch (error) {
    invoice.status = previousStatus;
    invoice.paidAt = previousPaidAt;
    console.error("PDF invoice gagal diperbarui:", error.message);
    return res.status(500).json({ error: "Status pembayaran belum diperbarui karena PDF gagal dibuat." });
  }
  addActivity("Status pembayaran diperbarui", `${invoice.id} · ${invoice.status}`, req.session.user.name);
  save();
  const notification = previousStatus === invoice.status ? null : await sendCustomerEmail(
    invoice.customerEmail,
    `Status invoice ${invoice.id} diperbarui · ${invoice.status}`,
    `Status pembayaran invoice Anda telah diperbarui.\n\nNomor invoice: ${invoice.id}\nLayanan: ${invoice.description}\nJumlah: Rp ${invoice.amount.toLocaleString("id-ID")}\nStatus: ${invoice.status}\nJatuh tempo: ${invoice.dueDate}\nDiperbarui oleh: ${req.session.user.name}`,
    invoice.pdfPath ? [{ filename: `${invoice.id}.pdf`, path: invoice.pdfPath }] : []
  );
  res.json({ invoice, ...(notification ? { notification } : {}) });
}

async function download(req, res) {
  const invoice = data.invoices.find((entry) => entry.id === req.params.id);
  if (!invoice) return res.status(404).json({ error: "Invoice tidak ditemukan." });
  const isOwner = req.session.user.role === "client" &&
    (invoice.customerId === getCustomerId(req.session.user) || invoice.customerEmail === getCustomerEmail(req.session.user));
  const isInternal = req.session.user.role === "admin";
  if (!isOwner && !isInternal) return res.status(404).json({ error: "Invoice tidak ditemukan." });

  try {
    const pdfPath = invoice.pdfPath && fs.existsSync(invoice.pdfPath)
      ? invoice.pdfPath
      : await createInvoicePdf(invoice);
    invoice.pdfPath = pdfPath;
    save();
    res.download(pdfPath, `${invoice.id}.pdf`);
  } catch (error) {
    console.error("Unduh PDF invoice gagal:", error.message);
    res.status(500).json({ error: "PDF invoice tidak dapat dibuat." });
  }
}

module.exports = { listInternal, listCustomer, create, updatePaymentStatus, download };
