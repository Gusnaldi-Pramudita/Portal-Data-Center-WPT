const { sendTestEmail } = require("../services/emailService");
const { isConfigured, resetTransporter } = require("../services/smtpTransport");
const { saveEmailConfig, publicEmailSettings } = require("../services/emailSettingsStore");

function emailSettings(req, res) {
  res.json({
    configured: isConfigured(),
    ...publicEmailSettings()
  });
}

function updateEmailSettings(req, res) {
  const { authType } = req.body;
  if (!["basic", "oauth2"].includes(authType)) {
    return res.status(400).json({ error: "Metode autentikasi email tidak valid." });
  }
  try {
    saveEmailConfig(req.body);
    resetTransporter();
    res.json({
      configured: isConfigured(),
      ...publicEmailSettings(),
      message: "Konfigurasi Outlook tersimpan. Kirim email uji untuk memverifikasi pengiriman."
    });
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ error: error.message });
    throw error;
  }
}

async function testEmail(req, res) {
  const email = String(req.body.email || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Alamat email tujuan tidak valid." });
  try {
    res.json(await sendTestEmail(email));
  } catch (error) {
    console.error("Tes SMTP gagal:", error.message);
    res.status(502).json({ error: "Email tes gagal dikirim. Periksa host, port, autentikasi SMTP, dan kebijakan Microsoft 365." });
  }
}

module.exports = { emailSettings, updateEmailSettings, testEmail };
