import { useEffect, useState } from "react";
import { api } from "../../api.js";
import { Button, PageHeading, SettingsSkeleton, useToast } from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function EmailSettingsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/settings/email");
  const [authType, setAuthType] = useState("oauth2");
  const [password, setPassword] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [refreshToken, setRefreshToken] = useState("");
  const [oauthTokenUrl, setOauthTokenUrl] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [configError, setConfigError] = useState("");
  const [testError, setTestError] = useState("");
  const { Toast, show } = useToast();

  useEffect(() => {
    if (data?.authType) setAuthType(data.oauthConfigured || data.passwordSet ? data.authType : "oauth2");
    if (data?.oauthTokenUrl) setOauthTokenUrl(data.oauthTokenUrl);
  }, [data?.authType, data?.oauthConfigured, data?.passwordSet, data?.oauthTokenUrl]);

  async function saveConfiguration(event) {
    event.preventDefault();
    setSaving(true);
    setConfigError("");
    try {
      const result = await api("/api/internal/settings/email", {
        method: "PUT",
        body: { authType, password, clientId, clientSecret, refreshToken, oauthTokenUrl }
      });
      setPassword("");
      setClientId("");
      setClientSecret("");
      setRefreshToken("");
      await reload();
      show(result.message);
    } catch (requestError) {
      setConfigError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function sendTest(event) {
    event.preventDefault();
    setTesting(true);
    setTestError("");
    try {
      const result = await api("/api/internal/settings/email/test", { method: "POST", body: { email } });
      show(result.message);
    } catch (requestError) {
      setTestError(requestError.message);
    } finally {
      setTesting(false);
    }
  }

  return <>
    <PageHeading eyebrow="INTERNAL / CONFIGURATION" title="Konfigurasi email" description="Atur pengiriman invoice dan laporan operasional melalui mailbox Outlook WPT." />
    {error && <div className="notice notice-error">{error}</div>}
    {loading ? <SettingsSkeleton /> : data && <>
      <section className="settings-hero">
        <div className="settings-hero-copy"><span className="panel-kicker">OUTGOING MAIL · MICROSOFT 365</span><h2>{data.configured ? "SMTP siap digunakan" : "Lengkapi koneksi Outlook"}</h2><p>{data.configured ? "Invoice, laporan barang, dan penyelesaian Smart Hands menggunakan mailbox WPT ini." : "Simpan autentikasi mailbox, lalu kirim email uji sebelum digunakan untuk pengiriman otomatis."}</p></div>
        <span className={`settings-status ${data.configured ? "settings-status-ready" : ""}`}><i />{data.configured ? "TERKONFIGURASI" : "BELUM AKTIF"}</span>
      </section>
      <div className="settings-grid">
        <section className="panel settings-panel"><div className="panel-heading"><div><span className="panel-kicker">PENGATURAN OUTLOOK</span><h2>Pengirim WPT</h2></div></div>
          <dl className="settings-details">
            <div><dt>Mailbox pengirim</dt><dd>{data.from || "cs@wptech.co.id"}</dd></div>
            <div><dt>SMTP server</dt><dd>{data.host || "smtp.office365.com"} · port {data.port || 587}</dd></div>
            <div><dt>Koneksi</dt><dd>{data.secure ? "TLS langsung" : "STARTTLS"}</dd></div>
          </dl>
          <form className="settings-config-form" onSubmit={saveConfiguration}>
            <label>Metode autentikasi<select value={authType} onChange={(event) => setAuthType(event.target.value)}><option value="oauth2">OAuth 2.0 (disarankan untuk Microsoft 365)</option><option value="basic">Kata sandi / app password (SMTP AUTH)</option></select></label>
            {authType === "basic" ? <label>Kata sandi atau app password<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={data.passwordSet ? "Kosongkan untuk mempertahankan kredensial tersimpan" : "Masukkan kredensial mailbox"} required={!data.passwordSet} /></label> : <>
              <label>Microsoft Entra application (client) ID<input value={clientId} onChange={(event) => setClientId(event.target.value)} placeholder={data.oauthConfigured ? "Kosongkan untuk mempertahankan nilai tersimpan" : "Client ID aplikasi"} required={!data.oauthConfigured} /></label>
              <label>Client secret<input type="password" autoComplete="new-password" value={clientSecret} onChange={(event) => setClientSecret(event.target.value)} placeholder={data.oauthConfigured ? "Kosongkan untuk mempertahankan kredensial tersimpan" : "Client secret"} required={!data.oauthConfigured} /></label>
              <label>Refresh token<input type="password" autoComplete="new-password" value={refreshToken} onChange={(event) => setRefreshToken(event.target.value)} placeholder={data.oauthConfigured ? "Kosongkan untuk mempertahankan kredensial tersimpan" : "Refresh token dengan izin SMTP.Send"} required={!data.oauthConfigured} /></label>
              <label>OAuth token endpoint<input type="url" value={oauthTokenUrl} onChange={(event) => setOauthTokenUrl(event.target.value)} placeholder="https://login.microsoftonline.com/{tenant-id}/oauth2/v2.0/token" required /></label>
            </>}
            <p className="settings-footnote">Rahasia disimpan terenkripsi di server dan tidak ditampilkan kembali. Pastikan SMTP AUTH diizinkan untuk mailbox; OAuth memerlukan app registration dan izin SMTP.Send.</p>
            {configError && <div className="form-error" role="alert">{configError}</div>}
            <Button type="submit" disabled={saving}>{saving ? "Menyimpan..." : "Simpan konfigurasi"}</Button>
          </form>
        </section>
        <section className="panel settings-panel"><div className="panel-heading"><div><span className="panel-kicker">DIAGNOSTIK</span><h2>Kirim email uji</h2></div></div>
          <dl className="settings-details"><div><dt>Pengirim</dt><dd>{data.from || "cs@wptech.co.id"}</dd></div><div><dt>Status koneksi</dt><dd>{data.configured ? "Siap diuji" : "Simpan autentikasi terlebih dahulu"}</dd></div></dl>
          <form className="settings-test-form" onSubmit={sendTest}><label>Alamat email tujuan<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="email-penerima@perusahaan.co.id" required /></label><p>Email uji memverifikasi koneksi Outlook dan memastikan mailbox WPT dapat mengirim pesan.</p>{testError && <div className="form-error" role="alert">{testError}</div>}<Button type="submit" disabled={testing || !data.configured}>{testing ? "Mengirim..." : "Uji koneksi & kirim"}</Button></form>
        </section>
      </div>
      <div className="notice notice-info"><span className="audit-live-dot" /><span><strong>Pengiriman otomatis</strong><small>Invoice yang diterbitkan, laporan barang masuk, dan laporan Smart Hands yang selesai akan dikirim ke alamat customer terkait menggunakan {data.from || "cs@wptech.co.id"}.</small></span></div>
    </>}
    <Toast />
  </>;
}
