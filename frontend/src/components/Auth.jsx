import React, { useEffect, useState } from "react";
import { Package, QrCode, ArrowLeftRight, ShieldCheck } from "lucide-react";
import api from "../api";

export default function Auth({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState([]);

  useEffect(() => {
    api
      .get("/config")
      .then((r) => {
        if (r.data?.demoMode && Array.isArray(r.data.demoAccounts)) {
          setDemoAccounts(r.data.demoAccounts);
        }
      })
      .catch(() => {});
  }, []);

  const change = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const payload =
        mode === "login"
          ? { email: form.email.trim(), password: form.password }
          : { name: form.name.trim(), email: form.email.trim(), password: form.password };
      const { data } = await api.post(`/auth/${mode}`, payload);
      localStorage.setItem("ept_token", data.token);
      onLogin(data.user);
    } catch (err) {
      setError(err.response?.data?.error || "Unable to sign in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function demoSignIn(email) {
    setError("");
    setBusy(true);
    try {
      const { data } = await api.post("/auth/login", { email, password: "demo1234" });
      localStorage.setItem("ept_token", data.token);
      onLogin(data.user);
    } catch (err) {
      setError(err.response?.data?.error || "Demo sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-layout">
        <section className="auth-intro">
          <div className="brand-inline">
            <div className="brand-mark">
              <Package size={24} />
            </div>
            <div>
              <b>Equipment Pass</b>
              <small>Custody Tracker</small>
            </div>
          </div>
          <h1>Track every handover with confidence.</h1>
          <p className="auth-lead">
            Register shared gear, generate printable QR labels, transfer custody only after recipient acceptance, and confirm returns in one audit trail.
          </p>
          <div className="feature-list">
            <div className="feature-item">
              <div className="feature-icon"><QrCode size={18} /></div>
              <div>
                <b>Instant QR labels</b>
                <span>Download PNG or print clean labels for every asset.</span>
              </div>
            </div>
            <div className="feature-item">
              <div className="feature-icon"><ArrowLeftRight size={18} /></div>
              <div>
                <b>Confirmed handovers</b>
                <span>Custody updates only when the recipient accepts.</span>
              </div>
            </div>
            <div className="feature-item">
              <div className="feature-icon"><ShieldCheck size={18} /></div>
              <div>
                <b>Full return ledger</b>
                <span>Owners verify receipt before an item is marked returned.</span>
              </div>
            </div>
          </div>
        </section>

        <div className="auth-card">
          <h2>{mode === "login" ? "Welcome back" : "Create your account"}</h2>
          <p className="muted auth-sub">
            {mode === "login"
              ? "Sign in to manage equipment and pending requests."
              : "Start tracking equipment with QR passes in seconds."}
          </p>

          <div className="tabs" role="tablist" aria-label="Authentication mode">
            <button
              id="tab-login"
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={mode === "login" ? "active" : ""}
              onClick={() => { setMode("login"); setError(""); }}
            >
              Sign in
            </button>
            <button
              id="tab-register"
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={mode === "register" ? "active" : ""}
              onClick={() => { setMode("register"); setError(""); }}
            >
              Create account
            </button>
          </div>

          <form onSubmit={submit}>
            {mode === "register" && (
              <label htmlFor="auth-name">
                Full name
                <input
                  id="auth-name"
                  name="name"
                  value={form.name}
                  onChange={change}
                  required
                  placeholder="Alex Rivera"
                  autoComplete="name"
                />
              </label>
            )}
            <label htmlFor="auth-email">
              Email address
              <input
                id="auth-email"
                type="email"
                name="email"
                value={form.email}
                onChange={change}
                required
                placeholder="you@example.com"
                autoComplete="email"
              />
            </label>
            <label htmlFor="auth-password">
              Password
              <input
                id="auth-password"
                type="password"
                name="password"
                value={form.password}
                onChange={change}
                minLength={8}
                required
                placeholder="At least 8 characters"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
              />
            </label>

            {error && <p className="error" role="alert">{error}</p>}

            <button id="auth-submit" className="primary full" disabled={busy}>
              {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>

          {demoAccounts.length > 0 && (
            <div className="demo-box">
              <span className="demo-label">Try a demo workspace</span>
              <div className="demo-pills">
                {demoAccounts.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    className="demo-pill"
                    disabled={busy}
                    onClick={() => demoSignIn(acc.email)}
                  >
                    {acc.name.split(" ")[0]}
                  </button>
                ))}
              </div>
              <small className="muted tiny">Password: <code>demo1234</code> · Use two accounts to test handovers.</small>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
