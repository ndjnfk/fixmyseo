"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, getToken, setToken, takeLogoutReason } from "../lib/api";

export default function LoginForm() {
  const router = useRouter();
  const [mode, setMode] = useState("login");
  const [forgotMsg, setForgotMsg] = useState("");
  async function forgot() {
    if (!f.email) return setErr("Enter your email first");
    setErr("");
    try { await api("/auth/forgot", { method: "POST", body: { email: f.email } }); setForgotMsg("If that email has an account, a reset link was sent."); }
    catch (e) { setErr(e.message); }
  }
  const [f, setF] = useState({ email: "", password: "", orgName: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [ended, setEnded] = useState("");

  useEffect(() => {
    if (getToken()) router.replace("/sites");
    else setEnded(takeLogoutReason());
  }, []);

  async function submit(e) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const body = mode === "login" ? { email: f.email, password: f.password } : f;
      const { token } = await api(`/auth/${mode === "login" ? "login" : "register"}`, { method: "POST", body });
      setToken(token);
      router.push("/sites");
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const login = mode === "login";

  return (
    <div className="auth">
      <section className="auth-intro">
        <h1>Find and fix what holds your site back on Google</h1>
        <p className="muted">FixMySEO audits your website, researches keywords and brings in your Google Search Console data, then tells you exactly what to fix next.</p>
        <ul>
          <li>Technical SEO audit of every page</li>
          <li>Keyword research with demand and difficulty</li>
          <li>Search Console clicks, positions and quick wins</li>
          <li>Recommendations, index checks and traffic alerts</li>
        </ul>
        <p className="muted">
          Connect Google Search Console to bring in real clicks, impressions and positions alongside your crawl data.
          FixMySEO shows you which pages are losing rankings, which keywords are almost on page one, and what to fix
          first to move the needle.
        </p>
        <ul>
          <li>Score your site 0–100 and track it over time</li>
          <li>Spot thin content, duplicate titles and broken links instantly</li>
          <li>AI suggestions to close the gap on keywords that almost rank</li>
          <li>Webhook alerts when new critical issues appear</li>
        </ul>
        <p className="muted">
          No agency, no coding, no waiting weeks for a report. FixMySEO runs a full crawl in minutes and keeps
          re-auditing your site automatically so issues never pile up unnoticed.
        </p>
        <p className="muted">
          Built for founders, marketers and in-house teams who want real SEO data without the complexity of enterprise
          tools. Each audit checks page titles, meta descriptions, headings, canonical tags, internal links, page speed
          and structured data — then ranks every issue by impact so you know exactly where to start. Free to use, no
          credit card required.
        </p>
        <p className="muted small">
          Connecting Google is optional. See our <Link href="/privacy">Privacy Policy</Link> and <Link href="/terms">Terms</Link>.
        </p>
      </section>
      <form className="card" onSubmit={submit}>
        <h2>{login ? "Welcome back" : "Create your account"}</h2>
        <p className="muted" style={{ margin: "0 0 20px" }}>
          {login ? "Log in to your FixMySEO dashboard." : "Create a free account and run your first site audit."}
        </p>
        <div className="stack" style={{ gap: 14 }}>
          {!login && (
            <label className="field"><span>Organization name</span>
              <input placeholder="Acme Inc." value={f.orgName} onChange={set("orgName")} required />
            </label>
          )}
          <label className="field"><span>Email</span>
            <input type="email" placeholder="you@example.com" value={f.email} onChange={set("email")} required />
          </label>
          <label className="field"><span>Password</span>
            <input type="password" placeholder="Min 8 characters" value={f.password} onChange={set("password")} required minLength={8} />
          </label>
          {ended && !err && <div className="notice warn small">Your session ended ({ended}). Please log in again.</div>}
          {err && <div className="notice error">{err}</div>}
          <button disabled={busy} style={{ width: "100%", padding: "11px 16px" }}>
            {busy ? "Please wait..." : login ? "Login" : "Create account"}
          </button>
          <div className="muted small" style={{ textAlign: "center" }}>
            {login ? "Don't have an account? " : "Already have an account? "}
            <button type="button" className="link-btn" onClick={() => { setErr(""); setMode(login ? "register" : "login"); }}>
              {login ? "Register" : "Login"}
            </button>
          </div>
        </div>
        {login && <p className="small" style={{ marginTop: 10 }}><button type="button" className="link-btn" onClick={forgot}>Forgot password?</button>{forgotMsg && <span className="muted"> {forgotMsg}</span>}</p>}
        </form>
    </div>
  );
}
