const path = require("node:path");
const { createReport } = require("./pdfService");
const { getTransporter } = require("./smtpTransport");
const { getEmailConfig } = require("./emailSettingsStore");

async function sendReport(kind, record) {
  const reportPath = await createReport(kind, record);
  const downloadUrl = `/api/reports/${encodeURIComponent(path.basename(reportPath))}`;
  const subject = kind === "inventory"
    ? `Laporan barang ${record.direction.toLowerCase()} · ${record.id}`
    : `Laporan Smart Hands selesai · ${record.id}`;
  const text = kind === "inventory"
    ? `Pergerakan barang ${record.direction.toLowerCase()} telah disetujui dan tercatat oleh WPT.\n\nReferensi aset: ${record.id}\nNomor approval: ${record.approvalId || "—"}\nStatus: ${record.status}\nPemohon: ${record.requestedBy || "—"}\nDireview oleh: ${record.reviewer || "—"}\n\nTerlampir laporan audit resmi WPT Data Center.`
    : `Tiket Smart Hands ${record.id} telah selesai.\n\nLayanan: ${record.title}\nLokasi: ${record.location}\nPIC WPT: ${record.assignee}\n\nTerlampir laporan resmi WPT Data Center.`;
  const delivery = await sendCustomerEmail(record.email, subject, text, [{ filename: `${record.id}.pdf`, path: reportPath }]);
  return { pdfCreated: true, ...delivery, downloadUrl };
}

async function sendCustomerEmail(recipients, subject, text, attachments = []) {
  const to = (Array.isArray(recipients) ? recipients : [recipients])
    .filter((recipient) => typeof recipient === "string" && recipient.trim())
    .map((recipient) => recipient.trim());
  if (!to.length) return { emailed: false, message: "Notifikasi tidak terkirim karena alamat email customer tidak tersedia." };

  try {
    const mailer = getTransporter();
    if (!mailer) return { emailed: false, message: "SMTP WPT belum dikonfigurasi; email belum terkirim." };
    const emailConfig = getEmailConfig();
    await mailer.sendMail({
      from: emailConfig.from || emailConfig.user,
      to,
      subject,
      text,
      ...(attachments.length ? { attachments } : {})
    });
    return { emailed: true, message: `Email pemberitahuan dikirim ke ${to.join(", ")}.` };
  } catch (error) {
    console.error("Email pemberitahuan customer gagal dikirim:", error.message);
    return { emailed: false, message: "Aktivitas tersimpan, tetapi email gagal dikirim. Periksa konfigurasi SMTP atau log server." };
  }
}

async function sendTestEmail(email) {
  const mailer = getTransporter();
  if (!mailer) throw new Error("SMTP belum dikonfigurasi.");
  await mailer.verify();
  const emailConfig = getEmailConfig();
  const result = await mailer.sendMail({
    from: emailConfig.from || emailConfig.user,
    to: email,
    subject: "Tes konfigurasi email WPT Data Center",
    text: "Konfigurasi SMTP WPT berhasil mengirim email uji."
  });
  return { sent: true, message: `Email tes berhasil dikirim ke ${email}.`, messageId: result.messageId };
}

module.exports = { sendCustomerEmail, sendReport, sendTestEmail };
