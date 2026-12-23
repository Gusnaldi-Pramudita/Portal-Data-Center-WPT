import { useEffect, useState } from "react";
import { api } from "../../api.js";
import {
  Button,
  ConfirmDialog,
  ErrorState,
  InlineNotice,
  PageHeading,
  SettingsSkeleton,
  StatusBadge,
  useToast
} from "../../components/ui/index.jsx";
import { useResource } from "../../hooks.js";

export default function EmailSettingsPage() {
  const { data, loading, error, reload } = useResource("/api/internal/settings/email");
  const [authType, setAuthType] = useState("oauth2");
  const [password, setPassword] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [refreshToken, setRefreshToken] = useState("");
  const [oauthTokenUrl, setOauthTokenUrl] = useState("");
  const [showSecrets, setShowSecrets] = useState(false);
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [configError, setConfigError] = useState("");
  const [testError, setTestError] = useState("");
  const { Toast, show } = useToast();

  useEffect(() => {
    if (data?.authType) setAuthType(data.oauthConfigured || data.passwordSet ? data.authType : "oauth2");
    if (data?.oauthTokenUrl) setOauthTokenUrl(data.oauthTokenUrl);
  }, [data?.authType, data?.oauthConfigured, data?.passwordSet, data?.oauthTokenUrl]);

  const hasUnsavedChanges = Boolean(
    password ||
      clientId ||
      clientSecret ||
      refreshToken ||
      (data && oauthTokenUrl !== (data.oauthTokenUrl || "")) ||
      (data && authType !== (data.oauthConfigured || data.passwordSet ? data.authType : "oauth2"))
  );

  function resetDraft() {
    setAuthType(data?.oauthConfigured || data?.passwordSet ? data.authType : "oauth2");
    setOauthTokenUrl(data?.oauthTokenUrl || "");
    setPassword("");
    setClientId("");
    setClientSecret("");
    setRefreshToken("");
    setConfigError("");
  }

  function requestSave(event) {
    event.preventDefault();
    if (saving) return;
    setConfigError("");
    setConfirmSaveOpen(true);
  }

  async function confirmSaveConfiguration() {
    if (saving) return;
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
      setConfirmSaveOpen(false);
      await reload();
      show(result.message || "Perubahan berhasil disimpan.");
    } catch (requestError) {
      setConfigError(requestError.message || "Perubahan belum tersimpan. Periksa koneksi dan coba lagi.");
      setConfirmSaveOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function sendTest(event) {
    event.preventDefault();
    if (testing) return;
    setTesting(true);
    setTestError("");
    try {
      const result = await api("/api/internal/settings/email/test", { method: "POST", body: { email } });
      show(result.message || "Email uji berhasil dikirim.");
    } catch (requestError) {
      setTestError(requestError.message);
    } finally {
      setTesting(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="INTERNAL / CONFIGURATION"
        title="Konfigurasi email & SMTP"
        description="Atur pengiriman invoice dan laporan operasional melalui mailbox Outlook WPT."
      />

      {error && <ErrorState title="Gagal memuat konfigurasi email" message={error} onRetry={reload} />}

      {loading ? (
        <SettingsSkeleton />
      ) : (
        data && (
          <>
            <section className="settings-hero">
              <div className="settings-hero-copy">
                <span className="panel-kicker">OUTGOING MAIL · MICROSOFT 365</span>
                <h2>{data.configured ? "SMTP siap digunakan" : "Lengkapi koneksi Outlook"}</h2>
                <p>
                  {data.configured
                    ? "Invoice, laporan barang, dan penyelesaian Smart Hands menggunakan mailbox WPT ini."
                    : "Simpan autentikasi mailbox, lalu kirim email uji sebelum digunakan untuk pengiriman otomatis."}
                </p>
              </div>
              <StatusBadge value={data.configured ? "Aktif" : "Belum aktif"} />
            </section>

            {hasUnsavedChanges && (
              <div style={{ marginBottom: "16px" }}>
                <InlineNotice tone="warning">
                  Anda memiliki perubahan yang belum disimpan. Simpan konfigurasi atau batalkan untuk kembali ke nilai tersimpan.
                </InlineNotice>
              </div>
            )}

            <div className="settings-grid">
              <section className="panel settings-panel">
                <div className="panel-heading">
                  <div>
                    <span className="panel-kicker">PENGATURAN OUTLOOK</span>
                    <h2>Pengirim WPT</h2>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setShowSecrets((prev) => !prev)}
                  >
                    {showSecrets ? "Sembunyikan input" : "Tampilkan input"}
                  </Button>
                </div>

                <dl className="settings-details">
                  <div>
                    <dt>Mailbox pengirim</dt>
                    <dd>{data.from || "cs@wptech.co.id"}</dd>
                  </div>
                  <div>
                    <dt>SMTP server</dt>
                    <dd>
                      {data.host || "smtp.office365.com"} · port {data.port || 587}
                    </dd>
                  </div>
                  <div>
                    <dt>Koneksi</dt>
                    <dd>{data.secure ? "TLS langsung" : "STARTTLS"}</dd>
                  </div>
                </dl>

                <form className="settings-config-form" onSubmit={requestSave}>
                  <label>
                    Metode autentikasi
                    <select value={authType} onChange={(event) => setAuthType(event.target.value)}>
                      <option value="oauth2">OAuth 2.0 (disarankan untuk Microsoft 365)</option>
                      <option value="basic">Kata sandi / app password (SMTP AUTH)</option>
                    </select>
                  </label>

                  {authType === "basic" ? (
                    <label>
                      Kata sandi atau app password
                      <input
                        type={showSecrets ? "text" : "password"}
                        autoComplete="new-password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder={
                          data.passwordSet
                            ? "Kosongkan untuk mempertahankan kredensial tersimpan"
                            : "Masukkan kredensial mailbox"
                        }
                        required={!data.passwordSet}
                      />
                    </label>
                  ) : (
                    <>
                      <label>
                        Microsoft Entra application (client) ID
                        <input
                          value={clientId}
                          onChange={(event) => setClientId(event.target.value)}
                          placeholder={
                            data.oauthConfigured
                              ? "Kosongkan untuk mempertahankan nilai tersimpan"
                              : "Client ID aplikasi"
                          }
                          required={!data.oauthConfigured}
                        />
                      </label>
                      <label>
                        Client secret
                        <input
                          type={showSecrets ? "text" : "password"}
                          autoComplete="new-password"
                          value={clientSecret}
                          onChange={(event) => setClientSecret(event.target.value)}
                          placeholder={
                            data.oauthConfigured
                              ? "Kosongkan untuk mempertahankan kredensial tersimpan"
                              : "Client secret"
                          }
                          required={!data.oauthConfigured}
                        />
                      </label>
                      <label>
                        Refresh token
                        <input
                          type={showSecrets ? "text" : "password"}
                          autoComplete="new-password"
                          value={refreshToken}
                          onChange={(event) => setRefreshToken(event.target.value)}
                          placeholder={
                            data.oauthConfigured
                              ? "Kosongkan untuk mempertahankan kredensial tersimpan"
                              : "Refresh token dengan izin SMTP.Send"
                          }
                          required={!data.oauthConfigured}
                        />
                      </label>
                      <label>
                        OAuth token endpoint
                        <input
                          type="url"
                          value={oauthTokenUrl}
                          onChange={(event) => setOauthTokenUrl(event.target.value)}
                          placeholder="https://login.microsoftonline.com/{tenant-id}/oauth2/v2.0/token"
                          required
                        />
                      </label>
                    </>
                  )}

                  <p className="settings-footnote">
                    Rahasia disimpan terenkripsi di server dan tidak pernah ditampilkan kembali. Pastikan SMTP AUTH diizinkan untuk mailbox; OAuth memerlukan izin SMTP.Send.
                  </p>

                  {configError && (
                    <div className="form-error" role="alert">
                      {configError}
                    </div>
                  )}

                  <div className="button-row" style={{ flexWrap: "wrap", gap: "8px" }}>
                    <Button type="submit" disabled={saving}>
                      {saving ? "Menyimpan..." : "Simpan konfigurasi"}
                    </Button>
                    {hasUnsavedChanges && (
                      <Button type="button" variant="secondary" onClick={resetDraft} disabled={saving}>
                        Batalkan perubahan
                      </Button>
                    )}
                  </div>
                </form>
              </section>

              <section className="panel settings-panel">
                <div className="panel-heading">
                  <div>
                    <span className="panel-kicker">DIAGNOSTIK</span>
                    <h2>Kirim email uji</h2>
                  </div>
                </div>
                <dl className="settings-details">
                  <div>
                    <dt>Pengirim</dt>
                    <dd>{data.from || "cs@wptech.co.id"}</dd>
                  </div>
                  <div>
                    <dt>Status koneksi</dt>
                    <dd>{data.configured ? "Siap diuji" : "Simpan autentikasi terlebih dahulu"}</dd>
                  </div>
                </dl>
                <form className="settings-test-form" onSubmit={sendTest}>
                  <label>
                    Alamat email tujuan
                    <input
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="email-penerima@perusahaan.co.id"
                      required
                    />
                  </label>
                  <p>Email uji memverifikasi koneksi Outlook dan memastikan mailbox WPT dapat mengirim pesan.</p>
                  {testError && (
                    <div className="form-error" role="alert">
                      {testError}
                    </div>
                  )}
                  <Button type="submit" disabled={testing || !data.configured}>
                    {testing ? "Mengirim..." : "Uji koneksi & kirim"}
                  </Button>
                </form>
              </section>
            </div>

            <div style={{ marginTop: "16px" }}>
              <InlineNotice>
                Pengiriman otomatis: invoice yang diterbitkan, laporan barang masuk, dan laporan Smart Hands yang selesai dikirim menggunakan {data.from || "cs@wptech.co.id"}.
              </InlineNotice>
            </div>
          </>
        )
      )}

      {confirmSaveOpen && (
        <ConfirmDialog
          title="Simpan konfigurasi email?"
          message="Pengaturan autentikasi SMTP/OAuth mailbox keluar WPT akan diperbarui di server."
          confirmLabel="Ya, simpan konfigurasi"
          onConfirm={confirmSaveConfiguration}
          onClose={() => setConfirmSaveOpen(false)}
          busy={saving}
        />
      )}

      <Toast />
    </>
  );
}
