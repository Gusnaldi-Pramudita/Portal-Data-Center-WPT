import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Button, LoadingScreen } from "../components/ui/index.jsx";
import wptLogo from "../assets/wpt-logo.png";

export default function LoginPage() {
  const { user, ready, demoEnabled, setUser } = useAuth();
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

  function chooseDemo(email) {
    setValues({ email, password: "WptDemo2026!" });
  }

  return <main className="login-page">
    <aside className="login-panel">
      <a className="brand login-brand" href="/"><img className="brand-logo" src={wptLogo} alt="WPT Tech" /><span className="brand-copy"><strong>DATA CENTER</strong><small>OPERATIONS PORTAL</small></span></a>
      <div className="login-copy"><span className="eyebrow"><i /> DATA CENTER SERVICES</span><h1>Operasional Data Center, dalam kendali.</h1><p>Akses layanan, aset, dan dukungan operasional Anda pada satu portal yang aman.</p></div>
      <div className="login-illustration" aria-hidden="true"><div className="rack-tower"><i /><i /><i /><i /><i /><i /><i /></div><div className="login-system-note"><span className="audit-live-dot" /><span><strong>INFRASTRUKTUR TERJAGA</strong><small>Lingkungan operasional WPT</small></span></div></div>
      <div className="login-foot"><span>PT Widjaja Piranti Teknologi</span><span>AMAN · TERPANTAU · TERINTEGRASI</span></div>
    </aside>
    <section className="login-form-wrap"><form className="login-card" onSubmit={submit}>
      <span className="eyebrow">PORTAL WPT</span><h2>Selamat datang</h2><p>Masuk ke portal internal atau customer.</p>
      <label>Email<input type="email" autoComplete="username" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} placeholder="nama@perusahaan.co.id" required /></label>
      <label>Kata sandi<input type="password" autoComplete="current-password" value={values.password} onChange={(event) => setValues({ ...values, password: event.target.value })} placeholder="Masukkan kata sandi" required /></label>
      {error && <div className="form-error" role="alert">{error}</div>}
      <Button type="submit" className="login-submit" disabled={busy}>{busy ? "Memverifikasi..." : "Masuk ke portal"}<span>→</span></Button>
      {demoEnabled && <div className="demo-access"><span>AKUN DEMO</span><div><button type="button" onClick={() => chooseDemo("admin@wpt.local")}>Admin WPT</button><button type="button" onClick={() => chooseDemo("klien@wpt.local")}>Customer</button></div><small>Kata sandi demo: <strong>WptDemo2026!</strong></small></div>}
      <Link className="register-link" to="/register">Belum punya akun? Daftar sebagai customer</Link>
    </form><div className="login-copyright">© {new Date().getFullYear()} WPT Data Center · Akses terbatas untuk pengguna berwenang</div></section>
  </main>;
}
