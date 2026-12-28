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
import { useT } from "../../i18n.jsx";

export default function EmailSettingsPage() {
  const { t } = useT();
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
      show(result.message || t("es.saved"));
    } catch (requestError) {
      setConfigError(requestError.message || t("es.saveError"));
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
      show(result.message || t("es.testSent"));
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
        title={t("es.title")}
        description={t("es.description")}
      />

      {error && <ErrorState title={t("es.loadError")} message={error} onRetry={reload} />}

      {loading ? (
        <SettingsSkeleton />
      ) : (
        data && (
          <>
            <section className="settings-hero">
              <div className="settings-hero-copy">
                <span className="panel-kicker">OUTGOING MAIL · MICROSOFT 365</span>
                <h2>{data.configured ? t("es.configured") : t("es.setup")}</h2>
                <p>
                  {data.configured
                    ? t("es.configuredText")
                    : t("es.setupText")}
                </p>
              </div>
              <StatusBadge value={data.configured ? t("es.active") : t("es.inactive")} />
            </section>

            {hasUnsavedChanges && (
              <div style={{ marginBottom: "16px" }}>
                <InlineNotice tone="warning">
                  {t("es.unsaved")}
                </InlineNotice>
              </div>
            )}

            <div className="settings-grid">
              <section className="panel settings-panel">
                <div className="panel-heading">
                  <div>
                    <span className="panel-kicker">{t("es.outlookKicker")}</span>
                    <h2>{t("es.sender")}</h2>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setShowSecrets((prev) => !prev)}
                  >
                    {showSecrets ? t("es.hideSecrets") : t("es.showSecrets")}
                  </Button>
                </div>

                <dl className="settings-details">
                  <div>
                    <dt>{t("es.mailbox")}</dt>
                    <dd>{data.from || "cs@wptech.co.id"}</dd>
                  </div>
                  <div>
                    <dt>{t("es.smtpServer")}</dt>
                    <dd>
                      {data.host || "smtp.office365.com"} · port {data.port || 587}
                    </dd>
                  </div>
                  <div>
                    <dt>{t("es.connection")}</dt>
                    <dd>{data.secure ? "TLS langsung" : "STARTTLS"}</dd>
                  </div>
                </dl>

                <form className="settings-config-form" onSubmit={requestSave}>
                  <label>
                    {t("es.authMethod")}
                    <select value={authType} onChange={(event) => setAuthType(event.target.value)}>
                      <option value="oauth2">{t("es.authOAuth")}</option>
                      <option value="basic">{t("es.authBasic")}</option>
                    </select>
                  </label>

                  {authType === "basic" ? (
                    <label>
                      {t("es.basicPassword")}
                      <input
                        type={showSecrets ? "text" : "password"}
                        autoComplete="new-password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder={
                          data.passwordSet
                            ? t("es.keepCredentials")
                            : t("es.enterCredentials")
                        }
                        required={!data.passwordSet}
                      />
                    </label>
                  ) : (
                    <>
                      <label>
                        {t("es.clientId")}
                        <input
                          value={clientId}
                          onChange={(event) => setClientId(event.target.value)}
                          placeholder={
                            data.oauthConfigured
                              ? t("es.keepCredentials")
                              : t("es.clientIdPlaceholder")
                          }
                          required={!data.oauthConfigured}
                        />
                      </label>
                      <label>
                        {t("es.clientSecret")}
                        <input
                          type={showSecrets ? "text" : "password"}
                          autoComplete="new-password"
                          value={clientSecret}
                          onChange={(event) => setClientSecret(event.target.value)}
                          placeholder={
                            data.oauthConfigured
                              ? t("es.keepCredentials")
                              : t("es.clientSecretPlaceholder")
                          }
                          required={!data.oauthConfigured}
                        />
                      </label>
                      <label>
                        {t("es.refreshToken")}
                        <input
                          type={showSecrets ? "text" : "password"}
                          autoComplete="new-password"
                          value={refreshToken}
                          onChange={(event) => setRefreshToken(event.target.value)}
                          placeholder={
                            data.oauthConfigured
                              ? t("es.keepCredentials")
                              : t("es.refreshTokenPlaceholder")
                          }
                          required={!data.oauthConfigured}
                        />
                      </label>
                      <label>
                        {t("es.tokenEndpoint")}
                        <input
                          type="url"
                          value={oauthTokenUrl}
                          onChange={(event) => setOauthTokenUrl(event.target.value)}
                          placeholder={t("es.tokenPlaceholder")}
                          required
                        />
                      </label>
                    </>
                  )}

                  <p className="settings-footnote">
                    {t("es.footnote")}
                  </p>

                  {configError && (
                    <div className="form-error" role="alert">
                      {configError}
                    </div>
                  )}

                  <div className="button-row" style={{ flexWrap: "wrap", gap: "8px" }}>
                    <Button type="submit" disabled={saving}>
                      {saving ? t("es.saving") : t("es.save")}
                    </Button>
                    {hasUnsavedChanges && (
                      <Button type="button" variant="secondary" onClick={resetDraft} disabled={saving}>
                        {t("es.cancelChanges")}
                      </Button>
                    )}
                  </div>
                </form>
              </section>

              <section className="panel settings-panel">
                <div className="panel-heading">
                  <div>
                    <span className="panel-kicker">{t("es.diagnosticKicker")}</span>
                    <h2>{t("es.testTitle")}</h2>
                  </div>
                </div>
                <dl className="settings-details">
                  <div>
                    <dt>{t("es.sender")}</dt>
                    <dd>{data.from || "cs@wptech.co.id"}</dd>
                  </div>
                  <div>
                    <dt>{t("es.connectionStatus")}</dt>
                    <dd>{data.configured ? t("es.readyToTest") : t("es.saveAuthFirst")}</dd>
                  </div>
                </dl>
                <form className="settings-test-form" onSubmit={sendTest}>
                  <label>
                    {t("es.testTo")}
                    <input
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder={t("es.testToPlaceholder")}
                      required
                    />
                  </label>
                  <p>{t("es.testHint")}</p>
                  {testError && (
                    <div className="form-error" role="alert">
                      {testError}
                    </div>
                  )}
                  <Button type="submit" disabled={testing || !data.configured}>
                    {testing ? t("es.sending") : t("es.sendTest")}
                  </Button>
                </form>
              </section>
            </div>

            <div style={{ marginTop: "16px" }}>
              <InlineNotice>
                {t("es.autoNotice", { from: data.from || "cs@wptech.co.id" })}
              </InlineNotice>
            </div>
          </>
        )
      )}

      {confirmSaveOpen && (
        <ConfirmDialog
          title={t("es.saveTitle")}
          message={t("es.saveMessage")}
          confirmLabel={t("es.saveConfirm")}
          onConfirm={confirmSaveConfiguration}
          onClose={() => setConfirmSaveOpen(false)}
          busy={saving}
        />
      )}

      <Toast />
    </>
  );
}
