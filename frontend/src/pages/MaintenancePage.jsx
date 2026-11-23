import { useState } from "react";
import wptLogo from "../assets/wpt-logo.png";

export default function MaintenancePage() {
  const [checking, setChecking] = useState(false);

  function checkAgain() {
    setChecking(true);
    window.setTimeout(() => window.location.reload(), 450);
  }

  return <main className="maintenance-page">
    <header className="maintenance-header">
      <a className="maintenance-brand" href="/" aria-label="WPT Data Center Portal">
        <img src={wptLogo} alt="WPT Tech" />
        <span><strong>WPT DATA CENTER</strong><small>OPERATIONS PORTAL</small></span>
      </a>
      <span className="maintenance-reference"><i /> STATUS LAYANAN</span>
    </header>
    <section className="maintenance-content">
      <div className="maintenance-copy">
        <span className="maintenance-kicker"><i /> PEMELIHARAAN SISTEM</span>
        <h1>Kami sedang merawat sistem.</h1>
        <p>Portal sementara tidak tersedia selama pemeliharaan. Silakan kembali beberapa saat lagi.</p>
        <button className="button button-primary maintenance-retry" type="button" onClick={checkAgain} disabled={checking}>
          <span className={checking ? "maintenance-spinner" : "maintenance-retry-mark"} aria-hidden="true" />
          {checking ? "Memeriksa layanan..." : "Periksa kembali"}
        </button>
        <small className="maintenance-help">Butuh bantuan segera? Hubungi kontak operasional WPT yang biasa Anda gunakan.</small>
      </div>
      <div className="maintenance-visual" aria-hidden="true">
        <div className="maintenance-grid" />
        <div className="maintenance-rack">
          {[1, 2, 3, 4, 5].map((unit) => <div className={`maintenance-unit maintenance-unit-${unit}`} key={unit}><span /><i /><i /><i /></div>)}
          <span className="maintenance-rack-label">WPT / DC-01</span>
        </div>
        <div className="maintenance-orbit maintenance-orbit-one" />
        <div className="maintenance-orbit maintenance-orbit-two" />
        <div className="maintenance-status-card"><span className="maintenance-status-dot" /><span><strong>MODE PEMELIHARAAN</strong><small>Akses akan dibuka kembali setelah pemeriksaan.</small></span></div>
      </div>
    </section>
    <footer className="maintenance-footer"><span>PT Widjaja Piranti Teknologi</span><span>Terima kasih atas pengertian Anda.</span></footer>
  </main>;
}
