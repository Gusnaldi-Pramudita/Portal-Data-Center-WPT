const fs = require("node:fs");
const config = require("../config/env");

const page = { left: 56, right: 539, width: 483 };
const colors = { ink: "#172d43", muted: "#63768a", line: "#dce4eb", accent: "#1d659d", pale: "#f1f5f8" };

function drawHeader(doc, title, reference) {
  if (fs.existsSync(config.brandLogoPath)) {
    doc.image(config.brandLogoPath, page.left, 34, { fit: [118, 64] });
  }
  doc.fillColor(colors.ink).font("Helvetica-Bold").fontSize(11)
    .text("PT WIDJAJA PIRANTI TEKNOLOGI", 190, 43, { width: 345 });
  doc.fillColor(colors.muted).font("Helvetica").fontSize(9)
    .text("WPT DATA CENTER  |  DOKUMEN OPERASIONAL", 190, 61, { width: 345 });
  doc.moveTo(page.left, 109).lineTo(page.right, 109).strokeColor(colors.accent).lineWidth(1.5).stroke();
  doc.y = 126;
  doc.fillColor(colors.ink).font("Helvetica-Bold").fontSize(17).text(title, page.left, doc.y, { width: page.width });
  doc.moveDown(0.55);
  doc.fillColor(colors.muted).font("Helvetica").fontSize(9).text(`Nomor referensi: ${reference}`, page.left, doc.y);
  doc.moveDown(1.25);
}

function drawKeyValueTable(doc, entries) {
  const labelWidth = 128;
  const valueX = page.left + labelWidth + 12;
  const valueWidth = page.width - labelWidth - 20;
  for (const [label, rawValue] of entries) {
    const value = String(rawValue || "-");
    doc.font("Helvetica").fontSize(10);
    const valueHeight = doc.heightOfString(value, { width: valueWidth, lineGap: 2 });
    const rowHeight = Math.max(34, valueHeight + 15);
    const y = doc.y;
    doc.rect(page.left, y, page.width, rowHeight).fill("#ffffff");
    doc.moveTo(page.left, y + rowHeight).lineTo(page.right, y + rowHeight).strokeColor(colors.line).lineWidth(0.6).stroke();
    doc.fillColor(colors.muted).font("Helvetica-Bold").fontSize(8).text(label.toUpperCase(), page.left + 9, y + 12, { width: labelWidth - 15 });
    doc.fillColor(colors.ink).font("Helvetica").fontSize(10).text(value, valueX, y + 10, { width: valueWidth, lineGap: 2 });
    doc.y = y + rowHeight;
  }
  doc.moveDown(1);
}

function drawInvoiceLine(doc, description, amount) {
  const y = doc.y;
  const descWidth = 335;
  const amountWidth = page.width - descWidth - 18;
  doc.rect(page.left, y, page.width, 27).fill(colors.pale);
  doc.fillColor(colors.muted).font("Helvetica-Bold").fontSize(8)
    .text("RINCIAN LAYANAN", page.left + 10, y + 9, { width: descWidth - 10 });
  doc.text("JUMLAH", page.left + descWidth, y + 9, { width: amountWidth - 10, align: "right" });
  const rowY = y + 27;
  doc.font("Helvetica").fontSize(10);
  const descriptionHeight = doc.heightOfString(String(description || "-"), { width: descWidth - 10, lineGap: 2 });
  const rowHeight = Math.max(42, descriptionHeight + 18);
  doc.fillColor(colors.ink).text(String(description || "-"), page.left + 10, rowY + 12, { width: descWidth - 10, lineGap: 2 });
  doc.text(amount, page.left + descWidth, rowY + 12, { width: amountWidth - 10, align: "right" });
  doc.moveTo(page.left, rowY + rowHeight).lineTo(page.right, rowY + rowHeight).strokeColor(colors.line).lineWidth(0.6).stroke();
  doc.y = rowY + rowHeight + 15;
}

function drawElectronicStamp(doc, reference) {
  const width = 168;
  const height = 55;
  if (doc.y > doc.page.height - 155) doc.addPage();
  const x = page.right - width;
  const y = doc.y + 5;
  doc.roundedRect(x, y, width, height, 4).lineWidth(1).strokeColor("#398463").stroke();
  doc.fillColor("#286f52").font("Helvetica-Bold").fontSize(8)
    .text("STEMPEL ELEKTRONIK WPT", x + 9, y + 10, { width: width - 18, align: "center", characterSpacing: 0.4 });
  doc.fillColor(colors.muted).font("Helvetica").fontSize(7)
    .text(`Diterbitkan otomatis | ${reference}`, x + 8, y + 25, { width: width - 16, align: "center" });
  doc.text("Bukan tanda tangan basah", x + 8, y + 38, { width: width - 16, align: "center" });
  doc.y = y + height + 12;
}

function drawFooter(doc, note) {
  const y = doc.page.height - 53;
  doc.moveTo(page.left, y).lineTo(page.right, y).strokeColor(colors.line).lineWidth(0.7).stroke();
  doc.fillColor(colors.muted).font("Helvetica").fontSize(7)
    .text(note, page.left, y + 9, { width: page.width, align: "left", lineGap: 1 });
  doc.fillColor("#8997a5").fontSize(7)
    .text("PT Widjaja Piranti Teknologi  |  WPT Data Center Portal", page.left, y + 28, { width: page.width, align: "center" });
}

module.exports = { drawElectronicStamp, drawFooter, drawHeader, drawInvoiceLine, drawKeyValueTable };
