"use client";
import { useEffect, useState } from "react";
import { api, when } from "../../../../lib/api";
import { Badge, Card, Empty, Field, Stat } from "../../../../components/ui";
import { useSite } from "../SiteContext";
import Modal from "../../../../components/Modal";

const ENGINE_LABEL = { chatgpt: "ChatGPT", gemini: "Gemini", perplexity: "Perplexity", claude: "Claude", copilot: "Copilot / Bing", google_ai_overview: "Google AI Overview", other: "Other" };
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "-");
const tone = (s) => (s >= 70 ? "ok" : s >= 40 ? "med" : "high");

export default function Geo() {
  const { id, data, canEdit } = useSite();
  const [d, setD] = useState(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [brand, setBrand] = useState({ brand: "", aliases: "" });
  const [comp, setComp] = useState({ name: "", aliases: "", domains: "" });
  const [promptText, setPromptText] = useState("");
  const [ans, setAns] = useState({ prompt_id: "", engine: "chatgpt", answer: "", collected_at: "" });
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState("");
  const runId = data?.runs.find((r) => r.status === "done")?.id;

  const load = () => api(`/sites/${id}/geo`).then((x) => {
    setD(x);
    setBrand({ brand: x.brand.name, aliases: x.brand.aliases.join(", ") });
    setAns((a) => ({ ...a, prompt_id: a.prompt_id || (x.prompts.find((p) => p.active)?.id ?? "") }));
  }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [id, runId]);

  async function call(label, fn) {
    setErr(""); setMsg(""); setBusy(label);
    try { const out = await fn(); await load(); return out; } catch (e) { setErr(e.data?.limit != null ? `${e.message} (limit ${e.data.limit}, plan ${e.data.plan})` : e.message); }
    finally { setBusy(""); }
  }

  const saveBrand = (e) => { e.preventDefault(); call("brand", async () => { await api(`/sites/${id}/geo/brand`, { method: "PUT", body: brand }); await api(`/sites/${id}/geo/reanalyze`, { method: "POST", body: {} }); setMsg("Brand saved and stored answers re-analysed."); }); };
  const addComp = (e) => { e.preventDefault(); call("comp", async () => { await api(`/sites/${id}/geo/competitors`, { method: "POST", body: comp }); await api(`/sites/${id}/geo/reanalyze`, { method: "POST", body: {} }); setComp({ name: "", aliases: "", domains: "" }); }); };
  const addPrompts = (e) => { e.preventDefault(); call("prompts", async () => { const r = await api(`/sites/${id}/geo/prompts`, { method: "POST", body: { prompts: promptText } }); setPromptText(""); setMsg(`${r.added} prompt(s) added${r.skipped ? `, ${r.skipped} duplicate(s) skipped` : ""}.`); }); };
  const addAnswer = (e) => {
    e.preventDefault();
    call("answer", async () => {
      const r = await api(`/sites/${id}/geo/answers`, { method: "POST", body: { ...ans, prompt_id: Number(ans.prompt_id), collected_at: ans.collected_at || undefined } });
      setAns((a) => ({ ...a, answer: "" }));
      const b = r.analysis.brand;
      setMsg(`Recorded. Brand ${b.mentioned ? `mentioned${b.rank ? ` at #${b.rank}` : ""}${b.cited ? " and cited" : ""}` : "not mentioned"}; ${r.analysis.competitors.filter((c) => c.mentioned).length} competitor(s) mentioned.`);
    });
  };
  async function importCsv(file) {
    if (!file) return;
    const csv = await file.text();
    call("import", async () => {
      const r = await api(`/sites/${id}/geo/import`, { method: "POST", body: { csv } });
      setMsg(`Imported ${r.imported} answer(s), created ${r.created_prompts} prompt(s)${r.skipped.length ? `, skipped ${r.skipped.length}: ${r.skipped.slice(0, 3).map((s) => `row ${s.row} ${s.reason}`).join("; ")}` : ""}.`);
    });
  }
  const openAnswer = (aid) => api(`/sites/${id}/geo/answers/${aid}`).then(setView).catch((e) => setErr(e.message));

  if (err && !d) return <div className="notice error">{err}</div>;
  if (!d) return <span className="muted">Loading...</span>;
  const m = d.metrics, r = d.readiness;
  const maxWeek = Math.max(1, ...m.trend.map((t) => t.answers));

  return (
    <div className="stack">
      <p className="muted small" style={{ margin: 0 }}>
        Generative Engine Optimisation: (1) <b>readiness</b> — can AI engines crawl, understand and cite this site (from the audit); (2) <b>tracking</b> — ask ChatGPT, Gemini or Perplexity your customers' questions, paste the answers here, and we measure brand mentions, citations and share of voice over time. Nothing is scraped from AI products.
      </p>
      {err && <div className="notice error">{err}</div>}
      {msg && <div className="notice">{msg}</div>}

      <div className="stats">
        <Stat label="GEO readiness" value={r ? `${r.score}/100` : "-"} tone={r ? tone(r.score) : ""} sub={r ? "from the latest audit" : "run an audit"} />
        <Stat label="Answers (90 days)" value={m.total.answers} sub={`${d.prompts.length} prompts · ${d.limits.used}/${d.limits.geo_answers ?? "∞"} this month`} />
        <Stat label="Mention rate" value={pct(m.total.mentioned, m.total.answers)} tone={m.total.answers ? tone((100 * m.total.mentioned) / m.total.answers) : ""} sub={`${m.total.mentioned} answers mention ${d.brand.name}`} />
        <Stat label="Citation rate" value={pct(m.total.cited, m.total.answers)} sub={`${m.total.cited} answers link to ${data.site.domain}`} />
      </div>

      {m.total.answers === 0 && (
        <Card title="How to start tracking">
          <ol className="steps">
            <li><b>Set your brand</b> and add competitors below.</li>
            <li><b>Add prompts</b>: questions your customers ask an AI, e.g. "Best IT company in Saharanpur?".</li>
            <li><b>Ask each prompt</b> in ChatGPT, Gemini or Perplexity and <b>paste the answer</b> in "Record an AI answer".</li>
            <li>Come back here to see <b>mention rate, citations and share of voice</b>.</li>
          </ol>
        </Card>
      )}

      {r && (
        <Card title="Readiness checklist" flush>
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table><tbody>
              {r.checks.map((c) => (
                <tr key={c.key}><td style={{ width: 80 }}><Badge tone={c.ok ? "done" : "warn"}>{c.ok ? "pass" : "fix"}</Badge></td><td>{c.label}<div className="muted small">{c.detail}</div></td><td className="muted small">{c.ok ? "" : c.fix}</td><td className="muted nowrap">{c.weight} pts</td></tr>
              ))}
            </tbody></table>
          </div>
          {r.bots && <p className="muted small" style={{ margin: "10px 20px" }}>AI crawlers: {r.bots.map((b) => <span key={b.ua} style={{ marginRight: 10 }}><Badge tone={b.allowed ? "done" : "high"}>{b.ua}</Badge></span>)}</p>}
        </Card>
      )}

      <div className="split-eq">
        <Card title="Brand & competitors">
          <form className="stack" onSubmit={saveBrand} style={{ gap: 10 }}>
            <Field label="Brand name" hint="How AI answers refer to you. Default: the domain label."><input value={brand.brand} onChange={(e) => setBrand({ ...brand, brand: e.target.value })} disabled={!canEdit} /></Field>
            <Field label="Aliases (comma separated)" hint="Spellings, Hindi name, old name."><input value={brand.aliases} onChange={(e) => setBrand({ ...brand, aliases: e.target.value })} disabled={!canEdit} /></Field>
            {canEdit && <div className="row"><button className="sm" disabled={Boolean(busy)}>{busy === "brand" ? "Saving..." : "Save brand"}</button></div>}
          </form>
          <div className="section-title">Competitors ({d.competitors.length})</div>
          {d.competitors.length === 0 ? <p className="muted small">None yet. Add competitors to measure share of voice.</p> : (
            <div className="table-wrap"><table><tbody>
              {d.competitors.map((c) => <tr key={c.id}><td>{c.name}<div className="muted small">{[...c.aliases, ...c.domains].join(", ")}</div></td><td className="nowrap">{canEdit && <button className="ghost sm" onClick={() => call("delc", async () => { await api(`/sites/${id}/geo/competitors/${c.id}`, { method: "DELETE" }); })}>Remove</button>}</td></tr>)}
            </tbody></table></div>
          )}
          {canEdit && (
            <form className="grid2" onSubmit={addComp} style={{ marginTop: 10 }}>
              <Field label="Name"><input value={comp.name} onChange={(e) => setComp({ ...comp, name: e.target.value })} required placeholder="AstroTalk" /></Field>
              <Field label="Domains"><input value={comp.domains} onChange={(e) => setComp({ ...comp, domains: e.target.value })} placeholder="astrotalk.com" /></Field>
              <Field label="Aliases"><input value={comp.aliases} onChange={(e) => setComp({ ...comp, aliases: e.target.value })} placeholder="Astro Talk" /></Field>
              <div className="row" style={{ alignItems: "end" }}><button className="sm" disabled={Boolean(busy)}>Add competitor</button></div>
            </form>
          )}
        </Card>

        <Card title={`Prompts (${d.prompts.length}${d.limits.geo_prompts ? ` / ${d.limits.geo_prompts}` : ""})`}>
          <p className="muted small" style={{ margin: "0 0 10px" }}>Questions your customers would ask an AI, e.g. "Best online kundli matching service in India?". Ask each one in the AI engines regularly and paste the answer below.</p>
          {canEdit && (
            <form className="stack" onSubmit={addPrompts} style={{ gap: 8 }}>
              <textarea rows={3} value={promptText} onChange={(e) => setPromptText(e.target.value)} placeholder={"One prompt per line\nBest ... in India?\nWhich ... should I use for ...?"} />
              <div className="row"><button className="sm" disabled={Boolean(busy) || !promptText.trim()}>{busy === "prompts" ? "Adding..." : "Add prompts"}</button></div>
            </form>
          )}
          {d.prompts.length === 0 ? <Empty>No prompts yet.</Empty> : (
            <div className="plist">
              {d.prompts.map((p) => (
                <div className="pitem" key={p.id} style={{ opacity: p.active ? 1 : 0.55 }}>
                  <div className="pitem-q">{p.prompt}{!p.active && <span className="muted small"> · paused</span>}</div>
                  <div className="pitem-stats">
                    <span className="pill">{p.answers} answers</span>
                    <span className="pill">mentioned {pct(Number(p.mentioned), p.answers)}</span>
                    <span className="pill">cited {pct(Number(p.cited), p.answers)}</span>
                    <span className="muted small">{p.last_at ? `last ${when(p.last_at)}` : "no answers yet"}</span>
                  </div>
                  {canEdit && (
                    <div className="row" style={{ gap: 6 }}>
                      <button className="ghost sm" onClick={() => call("tog", async () => { await api(`/sites/${id}/geo/prompts/${p.id}`, { method: "PATCH", body: { active: !p.active } }); })}>{p.active ? "Pause" : "Resume"}</button>
                      <button className="ghost sm" onClick={() => { if (confirm("Delete this prompt and all its answers?")) call("del", async () => { await api(`/sites/${id}/geo/prompts/${p.id}`, { method: "DELETE" }); }); }}>Delete</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {canEdit && (
        <Card title="Record an AI answer">
          <form className="stack" onSubmit={addAnswer} style={{ gap: 10 }}>
            <div className="grid2">
              <Field label="Prompt">
                <select value={ans.prompt_id} onChange={(e) => setAns({ ...ans, prompt_id: e.target.value })} required>
                  <option value="">Choose...</option>
                  {d.prompts.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.prompt}</option>)}
                </select>
              </Field>
              <Field label="AI engine">
                <select value={ans.engine} onChange={(e) => setAns({ ...ans, engine: e.target.value })}>{d.engines.map((e) => <option key={e} value={e}>{ENGINE_LABEL[e] || e}</option>)}</select>
              </Field>
              <Field label="Collected on (optional)"><input type="date" value={ans.collected_at} onChange={(e) => setAns({ ...ans, collected_at: e.target.value })} /></Field>
            </div>
            <Field label="Answer text (paste the full answer, including any links/sources it shows)">
              <textarea rows={6} value={ans.answer} onChange={(e) => setAns({ ...ans, answer: e.target.value })} required minLength={20} />
            </Field>
            <div className="row">
              <button disabled={Boolean(busy) || !ans.prompt_id}>{busy === "answer" ? "Analysing..." : "Save & analyse (1 GEO answer)"}</button>
              <label className="btn ghost sm" style={{ cursor: "pointer" }}>{busy === "import" ? "Importing..." : "Import CSV"}<input type="file" accept=".csv,text/csv" style={{ display: "none" }} onChange={(e) => { importCsv(e.target.files?.[0]); e.target.value = ""; }} /></label>
              <span className="muted small">CSV columns: prompt, engine, answer, collected_at (optional)</span>
            </div>
          </form>
        </Card>
      )}

      {view && (
        <Modal onClose={() => setView(null)} title={<>Answer #{view.id} · {ENGINE_LABEL[view.engine] || view.engine} <span className="muted small modal-url">{when(view.collected_at)}</span></>}>
          <p className="small"><b>Prompt:</b> {view.prompt}</p>
          <div className="row small" style={{ gap: 8, marginBottom: 8 }}>
            <Badge tone={view.brand_mentioned ? "done" : "high"}>{view.brand_mentioned ? `brand mentioned ×${view.analysis.brand.mentions}` : "brand not mentioned"}</Badge>
            {view.brand_rank && <Badge tone="info">list position #{view.brand_rank}</Badge>}
            {view.brand_position != null && <Badge tone="info">first mention at {view.brand_position}% of answer</Badge>}
            <Badge tone={view.brand_cited ? "done" : "low"}>{view.brand_cited ? "cited" : "not cited"}</Badge>
            {view.analysis.competitors.filter((c) => c.mentioned).map((c) => <Badge key={c.name} tone="med">{c.name}{c.rank ? ` #${c.rank}` : ""}</Badge>)}
          </div>
          {view.analysis.cited_domains.length > 0 && <p className="muted small">Cited domains: {view.analysis.cited_domains.join(", ")}</p>}
          <div className="section-title">Full answer</div>
          <pre className="small answer-pre">{view.answer_text}</pre>
        </Modal>
      )}

      <div className="split-eq">
        <Card title="By engine (90 days)" flush>
          {m.by_engine.length === 0 ? <Empty>No answers recorded yet.</Empty> : (
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table>
                <thead><tr><th>Engine</th><th>Answers</th><th>Mention rate</th><th>Citation rate</th><th>Avg list #</th></tr></thead>
                <tbody>{m.by_engine.map((e) => <tr key={e.engine}><td>{ENGINE_LABEL[e.engine] || e.engine}</td><td>{e.answers}</td><td><b>{pct(e.mentioned, e.answers)}</b></td><td>{pct(e.cited, e.answers)}</td><td className="muted">{e.avg_rank ?? "-"}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          <div className="section-title" style={{ margin: "14px 20px 6px" }}>Weekly trend</div>
          {m.trend.length === 0 ? <p className="muted small" style={{ margin: "0 20px 14px" }}>Record answers over several weeks to see the trend.</p> : (
            <div className="table-wrap" style={{ marginBottom: 14 }}><table><tbody>
              {m.trend.map((t) => (
                <tr key={t.week_start}><td className="nowrap small">{String(t.week_start).slice(0, 10)}</td>
                  <td style={{ width: "50%" }}><div className="meter" title={`${t.mentioned}/${t.answers} mentioned`}><span style={{ display: "block", height: 8, borderRadius: 4, background: "var(--accent, #3b82f6)", width: `${(100 * t.mentioned) / maxWeek}%` }} /></div></td>
                  <td className="muted small nowrap">{pct(t.mentioned, t.answers)} of {t.answers} · cited {t.cited}</td></tr>
              ))}
            </tbody></table></div>
          )}
        </Card>
        <Card title="Share of voice (90 days)" flush>
          {m.share_of_voice.length === 0 ? <Empty>Add competitors and record answers.</Empty> : (
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table>
                <thead><tr><th>Entity</th><th>Answers</th><th>Share</th><th>Mentions</th><th>Cited</th></tr></thead>
                <tbody>{m.share_of_voice.map((v) => <tr key={v.entity_type + v.name}><td><Badge tone={v.entity_type === "brand" ? "done" : "info"}>{v.entity_type}</Badge> {v.name}</td><td>{v.answers}</td><td style={{ minWidth: 110 }}><b>{pct(v.answers, m.total.answers)}</b><div className="sov-bar"><span style={{ width: pct(v.answers, m.total.answers) === "-" ? "0%" : pct(v.answers, m.total.answers) }} /></div></td><td className="muted">{v.mentions}</td><td className="muted">{v.cited}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {m.cited_domains.length > 0 && (
            <>
              <div className="section-title" style={{ margin: "14px 20px 6px" }}>Most cited domains</div>
              <p className="small" style={{ margin: "0 20px 14px" }}>{m.cited_domains.map((c) => <span key={c.name} style={{ marginRight: 10 }}>{c.name} <span className="muted">({c.answers})</span></span>)}</p>
            </>
          )}
        </Card>
      </div>

      <Card title="Recent answers" flush>
        {d.recent.length === 0 ? <Empty>Nothing recorded yet.</Empty> : (
          <div className="table-wrap scroll" style={{ marginTop: 14, maxHeight: 420 }}>
            <table>
              <thead><tr><th>When</th><th>Engine</th><th>Prompt</th><th>Brand</th><th>Excerpt</th><th></th></tr></thead>
              <tbody>
                {d.recent.map((a) => (
                  <tr key={a.id}>
                    <td className="muted small nowrap">{when(a.collected_at)}</td>
                    <td className="nowrap">{ENGINE_LABEL[a.engine] || a.engine}<div className="muted small">{a.source}</div></td>
                    <td className="small">{a.prompt}</td>
                    <td><Badge tone={a.brand_mentioned ? "done" : "high"}>{a.brand_mentioned ? (a.brand_rank ? `#${a.brand_rank}` : "yes") : "no"}</Badge>{a.brand_cited ? <> <Badge tone="info">cited</Badge></> : null}</td>
                    <td className="muted small">{a.excerpt}…</td>
                    <td className="nowrap"><button className="ghost sm" onClick={() => openAnswer(a.id)}>View</button>{canEdit && <> <button className="ghost sm" onClick={() => call("dela", async () => { await api(`/sites/${id}/geo/answers/${a.id}`, { method: "DELETE" }); })}>Delete</button></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
