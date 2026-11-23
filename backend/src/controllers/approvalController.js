const crypto = require("node:crypto");
const { data, addActivity, save, now } = require("../models/store");
const { sendCustomerEmail, sendReport } = require("../services/emailService");

function list(req, res) {
  res.json(data.approvals);
}

function create(req, res) {
  const title = String(req.body.title || "").trim();
  const description = String(req.body.description || "").trim();
  const type = String(req.body.type || "Operasional").trim();
  if (!title || !description) return res.status(400).json({ error: "Judul dan detail approval wajib diisi." });
  const approval = {
    id: `APR-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
    title,
    description,
    type,
    requester: req.session.user.name,
    requesterId: req.session.user.id,
    status: "Menunggu",
    relatedItemId: null,
    createdAt: now(),
    reviewedAt: null
  };
  data.approvals.unshift(approval);
  addActivity("Approval diajukan", `${approval.title} · ${approval.id}`, req.session.user.name);
  save();
  res.status(201).json(approval);
}

async function review(req, res) {
  const approval = data.approvals.find((entry) => entry.id === req.params.id);
  if (!approval) return res.status(404).json({ error: "Approval tidak ditemukan." });
  const decision = req.body.status;
  if (!["Disetujui", "Ditolak"].includes(decision)) return res.status(400).json({ error: "Keputusan approval tidak valid." });
  if (approval.status !== "Menunggu") return res.status(409).json({ error: "Approval ini sudah pernah diproses." });

  const movementItem = approval.relatedItemId
    ? data.items.find((item) => item.id === approval.relatedItemId)
    : null;
  const storedItem = approval.storedItemId
    ? data.items.find((item) => item.id === approval.storedItemId)
    : null;
  const direction = approval.movementDirection || movementItem?.direction;
  if (approval.relatedItemId && !movementItem) return res.status(409).json({ error: "Catatan pergerakan barang tidak ditemukan." });
  if (decision === "Disetujui" && direction === "Masuk" && movementItem) {
    const duplicate = data.items.find((item) =>
      item.id !== movementItem.id &&
      item.serial.toLowerCase() === movementItem.serial.toLowerCase() &&
      item.direction === "Masuk" &&
      ["Tersimpan", "Menunggu approval"].includes(item.status)
    );
    if (duplicate) return res.status(409).json({ error: "Serial number sudah tercatat pada aset lain. Tolak request ini atau periksa data aset terlebih dahulu." });
  }
  if (decision === "Disetujui" && direction === "Keluar" && (!storedItem || storedItem.status !== "Tersimpan")) {
    return res.status(409).json({ error: "Perangkat sumber tidak lagi tersimpan. Periksa inventaris sebelum menyetujui." });
  }

  const reviewedAt = now();
  approval.status = decision;
  approval.reviewer = req.session.user.name;
  approval.reviewedAt = reviewedAt;
  let report;
  let notification;

  if (movementItem) {
    movementItem.reviewer = req.session.user.name;
    movementItem.reviewedAt = reviewedAt;
    if (decision === "Ditolak") {
      movementItem.status = "Ditolak";
    } else {
      movementItem.date = reviewedAt;
      movementItem.status = direction === "Masuk" ? "Tersimpan" : "Selesai";
      if (direction === "Keluar" && storedItem) {
        storedItem.status = "Keluar";
        storedItem.exitApprovalId = approval.id;
        storedItem.removedAt = reviewedAt;
        storedItem.removedBy = req.session.user.name;
        data.servers = data.servers.filter((server) => server.itemId !== storedItem.id);
      }
      if (direction === "Masuk" && movementItem.customerId && movementItem.category === "Server" &&
        !data.servers.some((server) => server.itemId === movementItem.id)) {
        data.servers.unshift({
          id: `srv-${crypto.randomBytes(4).toString("hex")}`,
          itemId: movementItem.id,
          customerEmail: movementItem.email,
          customerId: movementItem.customerId,
          hostname: `wpt-${movementItem.serial.toLowerCase().replace(/[^a-z0-9-]/g, "-")}`,
          service: "Colocation",
          location: movementItem.location,
          status: "Aktif",
          approvalId: approval.id,
          approvedAt: reviewedAt,
          approvedBy: req.session.user.name
        });
      }
      try {
        report = await sendReport("inventory", movementItem);
      } catch (error) {
        console.error("PDF pergerakan barang gagal dibuat:", error.message);
        report = { pdfCreated: false, emailed: false, message: "Approval tersimpan, tetapi PDF gagal dibuat." };
      }
    }
  }

  addActivity(`Approval ${decision.toLowerCase()}`, `${approval.title} · ${approval.id}`, req.session.user.name);
  save();
  if (decision === "Ditolak" && movementItem?.customerId) {
    notification = await sendCustomerEmail(
      approval.customerEmail || movementItem.email,
      `Request barang ${direction?.toLowerCase() || ""} ditolak · ${approval.id}`,
      `Request pergerakan barang Anda tidak disetujui oleh Admin WPT.\n\nReferensi: ${approval.id}\nPerangkat: ${movementItem.name}\nSerial number: ${movementItem.serial}\nArah: Barang ${direction?.toLowerCase() || "—"}\nTanggal rencana: ${movementItem.plannedDate || "—"}\nDiproses oleh: ${req.session.user.name}\nStatus: Ditolak`
    );
  }
  res.json({ approval, ...(report ? { report } : {}), ...(notification ? { notification } : {}) });
}

module.exports = { list, create, review };
