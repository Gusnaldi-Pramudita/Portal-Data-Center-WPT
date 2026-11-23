const fs = require("node:fs");
const path = require("node:path");
const config = require("../config/env");
const { data, getCustomerId, getCustomerEmail } = require("../models/store");

function download(req, res) {
  const filename = req.params.filename;
  if (!/^[a-z0-9-]+\.pdf$/i.test(filename)) return res.status(400).json({ error: "Nama laporan tidak valid." });

  const basename = path.basename(filename);
  const customerId = getCustomerId(req.session.user);
  const customerEmail = getCustomerEmail(req.session.user);
  const relatedItem = data.items.find((item) =>
    basename.startsWith(`${item.id}-`) && (item.customerId === customerId || item.email === customerEmail)
  );
  const relatedTicket = data.tickets.find((ticket) =>
    basename.startsWith(`${ticket.id}-`) && ticket.customerId === customerId
  );
  const canAccessAll = req.session.user.role === "admin";
  if (!canAccessAll && !relatedItem && !relatedTicket) return res.status(404).json({ error: "Laporan tidak ditemukan." });

  const filePath = path.resolve(config.reportsDir, basename);
  if (!filePath.startsWith(`${path.resolve(config.reportsDir)}${path.sep}`) || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Laporan tidak ditemukan." });
  }
  res.download(filePath, basename, (error) => {
    if (error && !res.headersSent) res.status(500).json({ error: "Laporan tidak dapat diunduh." });
  });
}

module.exports = { download };
