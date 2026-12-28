import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Button, LoadingScreen } from "../components/ui/index.jsx";
import wptLogo from "../assets/wpt-logo.png";
import ThemeToggle from "../components/ThemeToggle.jsx";
import LanguageToggle from "../components/LanguageToggle.jsx";
import { useT } from "../i18n.jsx";

export default function LoginPage() {
  const { user, ready, setUser } = useAuth();
  const { t } = useT();
  const navigate = useNavigate();
  const [values, setValues] = useState({ email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!ready) return <LoadingScreen />;
  if (user) return <Navigate to={user.role === "client" ? "/portal" : "/admin"} replace />;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api("/api/auth/login", { method: "POST", body: values });
      setUser(result.user);
      navigate(result.user.role === "client" ? "/portal" : "/admin", { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-page">
    <div className="floating-auth-actions">
      <LanguageToggle />
      <ThemeToggle />
    </div>
    <aside className="login-panel">
      <a className="brand login-brand" href="/"><img className="brand-logo" src={wptLogo} alt="WPT Tech" /><span className="brand-copy"><strong>DATA CENTER</strong><small>OPERATIONS PORTAL</small></span></a>
      <div className="login-copy"><span className="eyebrow"><i /> {t("auth.loginEyebrow")}</span><h1>{t("auth.loginHeadline")}</h1><p>{t("auth.loginIntro")}</p></div>
      <div className="login-illustration" aria-hidden="true"><div className="rack-tower"><i /><i /><i /><i /><i /><i /><i /></div><div className="login-system-note"><span className="audit-live-dot" /><span><strong>{t("auth.infraProtected")}</strong><small>{t("auth.infraSub")}</small></span></div></div>
      <div className="login-foot"><span>{t("auth.footerBrand")}</span><span>{t("auth.footerSecurity")}</span></div>
    </aside>
    <section className="login-form-wrap"><form className="login-card" onSubmit={submit}>
      <span className="eyebrow">{t("auth.portalEyebrow")}</span><h2>{t("auth.loginTitle")}</h2><p>{t("auth.loginIntro2")}</p>
      <label>{t("auth.email")}<input type="email" autoComplete="username" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} placeholder={t("auth.emailPlaceholder")} required /></label>
      <label>{t("auth.password")}<input type="password" autoComplete="current-password" value={values.password} onChange={(event) => setValues({ ...values, password: event.target.value })} placeholder={t("auth.passwordPlaceholder")} required /></label>
      {error && <div className="form-error" role="alert">{error}</div>}
      <Button type="submit" className="login-submit" disabled={busy}>{busy ? t("auth.loginButtonBusy") : t("auth.loginButton")}<span>→</span></Button>
      <Link className="register-link" to="/register">{t("auth.noAccount")}</Link>
    </form><div className="login-copyright">© {new Date().getFullYear()} WPT Data Center · {t("auth.limitedAccess")}</div></section>
  </main>;
}