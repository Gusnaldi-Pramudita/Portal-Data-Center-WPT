const fs = require("node:fs");
const path = require("node:path");
const PDFDocument = require("pdfkit");
const config = require("../config/env");
const { getTransporter } = require("./smtpTransport");
const { getEmailConfig } = require("./emailSettingsStore");
const { drawElectronicStamp, drawFooter, drawHeader, drawInvoiceLine, drawKeyValueTable } = require("./pdfLayout");

function formatCurrency(value) {
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
}

async function createInvoicePdf(invoice) {
  fs.mkdirSync(config.reportsDir, { recursive: true });
  const filePath = path.join(config.reportsDir, `${invoice.id}.pdf`);
  const doc = new PDFDocument({ size: "A4", margin: 56 });
  const output = fs.createWriteStream(filePath, { mode: 0o600 });
  const completion = new Promise((resolve, reject) => {
    output.on("finish", resolve);
    output.on("error", reject);
    doc.on("error", reject);
  });
  doc.pipe(output);

  drawHeader(doc, "Invoice", invoice.id);
  drawKeyValueTable(doc, [
    ["Tanggal terbit", new Date(invoice.issuedAt).toLocaleDateString("id-ID")],
    ["Jatuh tempo", new Date(invoice.dueDate).toLocaleDateString("id-ID")],
    ["Ditagihkan kepada", invoice.customerName],
    ["Email customer", invoice.customerEmail]
  ]);
  drawInvoiceLine(doc, invoice.description, formatCurrency(invoice.amount));
  doc.fillColor("#172d43").font("Helvetica-Bold").fontSize(13)
    .text(`TOTAL  ${formatCurrency(invoice.amount)}`, 56, doc.y, { width: 483, align: "right" });
  doc.moveDown(0.8);
  doc.fillColor("#63768a").font("Helvetica").fontSize(9).text(`Status pembayaran: ${invoice.status}`, 56, doc.y);
  doc.moveDown(0.7);
  doc.fillColor("#63768a").fontSize(9).text("Terima kasih telah menggunakan layanan Data Center WPT.", 56, doc.y);
  doc.moveDown(0.6);
  doc.fillColor("#63768a").fontSize(8)
    .text("Invoice ini bukan bukti pembayaran kecuali status pembayaran tercatat Lunas.", 56, doc.y, { width: 310 });
  drawElectronicStamp(doc, invoice.id);
  drawFooter(doc, "Dokumen elektronik yang diterbitkan PT Widjaja Piranti Teknologi. Cantumkan nomor invoice saat menghubungi tim WPT terkait tagihan.");
  doc.end();
  await completion;
  return filePath;
}

async function sendInvoice(invoice, filePath) {
  const mailer = getTransporter();
  if (!mailer) return { emailed: false, message: "Invoice tersedia sebagai PDF; email dilewati karena SMTP belum dikonfigurasi." };
  try {
    const emailConfig = getEmailConfig();
    await mailer.sendMail({
      from: emailConfig.from || emailConfig.user,
      to: invoice.customerEmail,
      subject: `Invoice Data Center WPT · ${invoice.id}`,
      text: `Terlampir invoice ${invoice.id} sebesar ${formatCurrency(invoice.amount)}.`,
      attachments: [{ filename: `${invoice.id}.pdf`, path: filePath }]
    });
    return { emailed: true, message: `Invoice dikirim ke ${invoice.customerEmail}.` };
  } catch (error) {
    console.error("Email invoice gagal dikirim:", error.message);
    return { emailed: false, message: "Invoice dibuat, tetapi email gagal dikirim. Periksa konfigurasi SMTP." };
  }
}

module.exports = { createInvoicePdf, sendInvoice };
