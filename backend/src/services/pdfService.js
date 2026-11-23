const fs = require("node:fs");
const path = require("node:path");
const PDFDocument = require("pdfkit");
const config = require("../config/env");
const { drawElectronicStamp, drawFooter, drawHeader, drawKeyValueTable } = require("./pdfLayout");

function safeName(value) {
  return String(value || "laporan").replace(/[^a-z0-9-_]/gi, "-").slice(0, 60);
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString("id-ID", { timeZone: "Asia/Jakarta" });
}

async function createReport(kind, record) {
  fs.mkdirSync(config.reportsDir, { recursive: true });
  const filePath = path.join(config.reportsDir, `${safeName(record.id)}-${Date.now()}.pdf`);
  const doc = new PDFDocument({ size: "A4", margin: 56 });
  const output = fs.createWriteStream(filePath, { mode: 0o600 });
  const completion = new Promise((resolve, reject) => {
    output.on("finish", resolve);
    output.on("error", reject);
    doc.on("error", reject);
  });
  doc.pipe(output);

  const title = kind === "inventory" ? "Laporan Pergerakan Barang" : "Laporan Penyelesaian Smart Hands";
  drawHeader(doc, title, record.id);
  const fields = kind === "inventory"
    ? [
        ["ID catatan aset", record.id],
        ["Aktivitas", record.direction],
        ["Nama barang", record.name],
        ["Kategori", record.category],
        ["Serial number", record.serial],
        ["Lokasi asal", record.sourceLocation || "-"],
        ["Lokasi / tujuan", record.location],
        ["Perusahaan", record.company],
        ["PIC customer", record.pic],
        ["Nomor approval", record.approvalId || "-"],
        ["Status", record.status || "-"],
        ["Diajukan oleh", record.requestedBy || "-"],
        ["Tanggal permintaan", formatDate(record.requestedAt || record.date)],
        ["Tanggal rencana", record.plannedDate || "-"],
        ["Direview oleh", record.reviewer || "-"],
        ["Waktu review", formatDate(record.reviewedAt)],
        ["Tanggal pergerakan", formatDate(record.date)]
      ]
    : [
        ["Layanan", record.title],
        ["Status", record.status],
        ["Lokasi", record.location],
        ["Perusahaan", record.client],
        ["PIC operasional", record.assignee],
        ["Deskripsi pekerjaan", record.description],
        ["Tanggal dibuat", formatDate(record.createdAt)],
        ["Tanggal diselesaikan", formatDate(record.updatedAt)]
      ];

  drawKeyValueTable(doc, fields);
  drawElectronicStamp(doc, record.id);
  drawFooter(doc, "Dokumen elektronik ini merangkum catatan portal pada saat diterbitkan. Status dan PIC mengacu pada data operasional WPT.");
  doc.end();
  await completion;
  return filePath;
}

module.exports = { createReport };
