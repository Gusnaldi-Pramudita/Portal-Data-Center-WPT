import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Button, LoadingScreen } from "../components/ui/index.jsx";
import wptLogo from "../assets/wpt-logo.png";
import ThemeToggle from "../components/ThemeToggle.jsx";
import LanguageToggle from "../components/LanguageToggle.jsx";
import { useT } from "../i18n.jsx";

export default function RegisterPage() {
  const { user, ready } = useAuth();
  const { t } = useT();
  const [values, setValues] = useState({ name: "", company: "", email: "", password: "", confirmPassword: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [notification, setNotification] = useState("");

  if (!ready) return <LoadingScreen />;
  if (user) return <Navigate to={user.role === "client" ? "/portal" : "/admin"} replace />;

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (values.password !== values.confirmPassword) {
      setError(t("auth.passwordMismatch"));
      return;
    }
    setBusy(true);
    try {
      const result = await api("/api/auth/register", {
        method: "POST",
        body: { name: values.name, company: values.company, email: values.email, password: values.password }
      });
      setNotification(result.notification?.message || "");
      setSubmitted(true);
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
      <div className="login-copy"><span className="eyebrow"><i /> {t("auth.registerEyebrow")}</span><h1>{t("auth.registerHeadline")}</h1><p>{t("auth.registerIntro")}</p></div>
      <div className="login-illustration" aria-hidden="true"><div className="rack-tower"><i /><i /><i /><i /><i /><i /><i /></div><div className="login-system-note"><span className="audit-live-dot" /><span><strong>{t("auth.accessBased")}</strong><small>{t("auth.accessManaged")}</small></span></div></div>
      <div className="login-foot"><span>{t("auth.footerBrand")}</span><span>{t("auth.footerSecurity")}</span></div>
    </aside>
    <section className="login-form-wrap register-form-wrap"><div className="login-card register-card">
      {submitted ? <div className="registration-success" role="status"><span className="eyebrow">{t("auth.registerSuccessEyebrow")}</span><h2>{t("auth.registerSuccessTitle")}</h2><p>{t("auth.registerSuccessText")}</p>{notification && <div className="registration-note">{notification}</div>}<Link className="button button-secondary" to="/">{t("auth.registerBack")}</Link></div> : <form onSubmit={submit}>
        <span className="eyebrow">{t("auth.registerCardEyebrow")}</span><h2>{t("auth.registerTitle")}</h2><p>{t("auth.registerCardIntro")}</p>
        <label>{t("auth.name")}<input type="text" autoComplete="name" value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} maxLength={100} required /></label>
        <label>{t("auth.company")}<input type="text" autoComplete="organization" value={values.company} onChange={(event) => setValues({ ...values, company: event.target.value })} maxLength={160} required /></label>
        <label>{t("auth.registerEmailLabel")}<input type="email" autoComplete="email" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} maxLength={254} placeholder={t("auth.registerEmailPlaceholder")} required /></label>
        <label>{t("auth.password")}<input type="password" autoComplete="new-password" value={values.password} onChange={(event) => setValues({ ...values, password: event.target.value })} minLength={8} maxLength={128} placeholder={t("auth.registerPasswordPlaceholder")} required /></label>
        <label>{t("auth.passwordConfirm")}<input type="password" autoComplete="new-password" value={values.confirmPassword} onChange={(event) => setValues({ ...values, confirmPassword: event.target.value })} minLength={8} maxLength={128} required /></label>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="registration-note">{t("auth.registrationNote")}</div>
        <Button type="submit" className="login-submit" disabled={busy}>{busy ? t("auth.registerButtonBusy") : t("auth.registerButton")}<span>→</span></Button>
        <div className="register-login">{t("auth.hasAccount2")} <Link to="/">{t("auth.loginLink")}</Link></div>
      </form>}
    </div><div className="login-copyright">© {new Date().getFullYear()} WPT Data Center · {t("auth.limitedAccess")}</div></section>
  </main>;
}