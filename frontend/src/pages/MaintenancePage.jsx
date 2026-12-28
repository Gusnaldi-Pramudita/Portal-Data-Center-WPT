import { useState } from "react";
import wptLogo from "../assets/wpt-logo.png";
import { useT } from "../i18n.jsx";

export default function MaintenancePage() {
  const { t } = useT();
  const [checking, setChecking] = useState(false);

  function checkAgain() {
    setChecking(true);
    window.setTimeout(() => window.location.reload(), 450);
  }

  return <main className="maintenance-page">
    <header className="maintenance-header">
      <a className="maintenance-brand" href="/" aria-label={t("maint.brandAria")}>
        <img src={wptLogo} alt="WPT Tech" />
        <span><strong>WPT DATA CENTER</strong><small>OPERATIONS PORTAL</small></span>
      </a>
      <span className="maintenance-reference"><i /> {t("maint.statusLabel")}</span>
    </header>
    <section className="maintenance-content">
      <div className="maintenance-copy">
        <span className="maintenance-kicker"><i /> {t("maint.kicker")}</span>
        <h1>{t("maint.title")}</h1>
        <p>{t("maint.text")}</p>
        <button className="button button-primary maintenance-retry" type="button" onClick={checkAgain} disabled={checking}>
          <span className={checking ? "maintenance-spinner" : "maintenance-retry-mark"} aria-hidden="true" />
          {checking ? t("maint.checking") : t("maint.retry")}
        </button>
        <small className="maintenance-help">{t("maint.help")}</small>
      </div>
      <div className="maintenance-visual" aria-hidden="true">
        <div className="maintenance-grid" />
        <div className="maintenance-rack">
          {[1, 2, 3, 4, 5].map((unit) => <div className={`maintenance-unit maintenance-unit-${unit}`} key={unit}><span /><i /><i /><i /></div>)}
          <span className="maintenance-rack-label">WPT / DC-01</span>
        </div>
        <div className="maintenance-orbit maintenance-orbit-one" />
        <div className="maintenance-orbit maintenance-orbit-two" />
        <div className="maintenance-status-card"><span className="maintenance-status-dot" /><span><strong>{t("maint.modeTitle")}</strong><small>{t("maint.modeText")}</small></span></div>
      </div>
    </section>
    <footer className="maintenance-footer"><span>{t("maint.footerCompany")}</span><span>{t("maint.footerThanks")}</span></footer>
  </main>;
}
