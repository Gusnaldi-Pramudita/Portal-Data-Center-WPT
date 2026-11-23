import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../auth.jsx";
import { Button, LoadingScreen } from "../components/ui/index.jsx";
import wptLogo from "../assets/wpt-logo.png";

export default function RegisterPage() {
  const { user, ready } = useAuth();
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
      setError("Konfirmasi kata sandi tidak sama.");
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
    <aside className="login-panel">
      <a className="brand login-brand" href="/"><img className="brand-logo" src={wptLogo} alt="WPT Tech" /><span className="brand-copy"><strong>DATA CENTER</strong><small>OPERATIONS PORTAL</small></span></a>
      <div className="login-copy"><span className="eyebrow"><i /> CUSTOMER ACCESS</span><h1>Akses layanan Data Center WPT.</h1><p>Ajukan akun perusahaan untuk melihat server, invoice, dan layanan operasional yang diaktifkan oleh tim WPT.</p></div>
      <div className="login-illustration" aria-hidden="true"><div className="rack-tower"><i /><i /><i /><i /><i /><i /><i /></div><div className="login-system-note"><span className="audit-live-dot" /><span><strong>AKSES BERDASARKAN IZIN</strong><small>Persetujuan dikelola Admin WPT</small></span></div></div>
      <div className="login-foot"><span>PT Widjaja Piranti Teknologi</span><span>AMAN · TERPANTAU · TERINTEGRASI</span></div>
    </aside>
    <section className="login-form-wrap register-form-wrap"><div className="login-card register-card">
      {submitted ? <div className="registration-success" role="status"><span className="eyebrow">PERMOHONAN DITERIMA</span><h2>Menunggu persetujuan WPT</h2><p>Tim Admin WPT akan memeriksa informasi perusahaan dan mengatur izin portal. Anda dapat masuk setelah akun disetujui.</p>{notification && <div className="registration-note">{notification}</div>}<Link className="button button-secondary" to="/">Kembali ke halaman masuk</Link></div> : <form onSubmit={submit}>
        <span className="eyebrow">PORTAL CUSTOMER</span><h2>Daftar akun</h2><p>Isi data perusahaan. Email kantor maupun Gmail dapat digunakan.</p>
        <label>Nama lengkap<input type="text" autoComplete="name" value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} maxLength={100} required /></label>
        <label>Nama perusahaan<input type="text" autoComplete="organization" value={values.company} onChange={(event) => setValues({ ...values, company: event.target.value })} maxLength={160} required /></label>
        <label>Email kantor atau Gmail<input type="email" autoComplete="email" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} maxLength={254} placeholder="nama@perusahaan.co.id atau nama@gmail.com" required /></label>
        <label>Kata sandi<input type="password" autoComplete="new-password" value={values.password} onChange={(event) => setValues({ ...values, password: event.target.value })} minLength={8} maxLength={128} placeholder="Minimal 8 karakter" required /></label>
        <label>Ulangi kata sandi<input type="password" autoComplete="new-password" value={values.confirmPassword} onChange={(event) => setValues({ ...values, confirmPassword: event.target.value })} minLength={8} maxLength={128} required /></label>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="registration-note">Akun tidak langsung aktif. Admin WPT akan menyetujui pendaftaran dan menentukan izin akses terlebih dahulu.</div>
        <Button type="submit" className="login-submit" disabled={busy}>{busy ? "Mengirim permohonan..." : "Kirim permohonan"}<span>→</span></Button>
        <div className="register-login">Sudah memiliki akun? <Link to="/">Masuk</Link></div>
      </form>}
    </div><div className="login-copyright">© {new Date().getFullYear()} WPT Data Center · Akses terbatas untuk pengguna berwenang</div></section>
  </main>;
}
