"use client";
import { useEffect, useState } from "react";
import { api, pollJob, when } from "../../../../lib/api";
import { Badge, Card, Chips, Empty, Stat } from "../../../../components/ui";
import { useSite } from "../SiteContext";
import Modal from "../../../../components/Modal";

const tone = (s) => (s >= 70 ? "ok" : s >= 40 ? "med" : "high");
const ISSUE_LABEL = {
  aeo_question_no_answer: "Question without a direct answer", aeo_long_answer: "Answer too long", aeo_faq_without_schema: "FAQ without schema",
  aeo_faq_schema_mismatch: "FAQ schema does not match page", aeo_schema_invalid: "Schema has missing fields", aeo_long_paragraphs: "Long paragraphs",
  aeo_intro_too_long: "Opening paragraph too long", aeo_heading_jumps: "Heading levels skip", aeo_no_author: "No author",
  aeo_no_date: "No date", aeo_stale_content: "Content not updated in 18+ months", aeo_no_questions: "No questions on a long page",
};
const COVER = { answered: { label: "answered", tone: "done" }, partial: { label: "partial", tone: "med" }, none: { label: "missing", tone: "high" } };

export default function Aeo() {
  const { id, data, canEdit, loadPending } = useSite();
  const [d, setD] = useState(null);
  const [err, setErr] = useState("");
  const [cover, setCover] = useState("all");
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const runId = data?.runs.find((r) => r.status === "done")?.id;

  useEffect(() => { api(`/sites/${id}/aeo`).then(setD).catch((e) => setErr(e.message)); }, [id, runId]);

  async function openPage(url) {
    setErr(""); setMsg("");
    try { setSel(await api(`/sites/${id}/aeo/page?url=${encodeURIComponent(url)}`)); }
    catch (e) { setErr(e.message); }
  }

  async function draft(q) {
    setErr(""); setMsg(""); setBusy(q.q);
    try {
      const r = await api(`/sites/${id}/ai/answer`, { method: "POST", body: { url: sel.url, question: q.q } });
      await pollJob(r.job_id);
      setMsg(`Draft answer for "${q.q}" is waiting in the AI tab for your review.`);
      loadPending();
    } catch (e) { setErr(e.data?.reason ? `${e.message}: ${e.data.reason}` : e.message); }
    setBusy("");
  }

  if (err && !d) return <div className="notice error">{err}</div>;
  if (!d) return <span className="muted">Loading...</span>;
  if (!d.ready) return <Empty title="No audit yet">Run an audit first. AEO signals are collected during the crawl.</Empty>;
  if (d.legacy) return <Empty title="Re-run the audit">This audit was made before AEO was added. Re-run it to collect answer-readiness signals.</Empty>;

  const s = d.summary;
  const qs = d.questions.filter((q) => cover === "all" || q.covered === cover);

  return (
    <div className="stack">
      <p className="muted small" style={{ margin: 0 }}>
        Answer Engine Optimisation: can Google AI Overviews, ChatGPT or Perplexity lift a direct answer from each page? Deterministic checks on question headings, answer length, FAQ/Article schema, author and dates. Audit: {when(d.audited_at)}.
      </p>
      {!sel && err && <div className="notice error">{err}</div>}
      {!sel && msg && <div className="notice">{msg}</div>}

      <div className="stats">
        <Stat label="AEO score" value={s.score != null ? `${s.score}/100` : "-"} tone={s.score != null ? tone(s.score) : ""} sub={`${s.pages} pages`} />
        <Stat label="Pages with questions" value={`${s.with_questions}/${s.pages}`} sub={`${s.questions} question headings`} />
        <Stat label="Answered directly" value={s.questions ? `${Math.round((100 * s.direct_answers) / s.questions)}%` : "-"} tone={s.questions ? tone((100 * s.direct_answers) / s.questions) : ""} sub={`${s.direct_answers} of ${s.questions}`} />
        <Stat label="FAQ schema pages" value={s.with_faq_schema} sub={`${s.schema_errors} with schema errors`} tone={s.schema_errors ? "med" : ""} />
        <Stat label="Author / dated" value={`${s.with_author} / ${s.with_dates}`} sub="pages with byline / date" />
      </div>

      {sel && (
        <Modal wide onClose={() => setSel(null)} title={<>Page detail <span className="muted small modal-url">{sel.url}</span></>}>
          {err && <div className="notice error" style={{ marginBottom: 12 }}>{err}</div>}
          {msg && <div className="notice" style={{ marginBottom: 12 }}>{msg}</div>}
          <div className="stats" style={{ marginBottom: 12 }}>
            <Stat label="AEO score" value={`${sel.score}/100`} tone={tone(sel.score)} sub={sel.article_like ? "article-type page" : "non-article page"} />
            <Stat label="Questions" value={sel.signals.question_count} sub={`${sel.signals.direct_count} answered directly`} />
            <Stat label="Opening paragraph" value={`${sel.signals.first_paragraph_words} words`} sub="20-80 recommended" />
            <Stat label="Author / date" value={sel.signals.author ? "yes" : "no"} sub={sel.signals.date_modified || sel.signals.date_published || "no date"} />
          </div>
          <div className="split-eq">
            <div>
              <div className="section-title">Checklist</div>
              <div className="table-wrap"><table><tbody>
                {sel.checks.map((c) => (
                  <tr key={c.key}><td style={{ width: 80 }}><Badge tone={c.ok ? "done" : "warn"}>{c.ok ? "pass" : "fix"}</Badge></td><td>{c.label}</td><td className="muted small">{c.ok ? "" : c.fix}</td><td className="muted nowrap">{c.weight} pts</td></tr>
                ))}
              </tbody></table></div>
              {sel.signals.schema?.errors?.length > 0 && (
                <>
                  <div className="section-title">Structured data problems</div>
                  <ul className="small" style={{ margin: 0 }}>{sel.signals.schema.errors.map((e, i) => <li key={i}><b>{e.type}.{e.field}</b> <span className="muted">{e.message}</span></li>)}</ul>
                </>
              )}
            </div>
            <div>
              <div className="section-title">Question headings on this page</div>
              {sel.signals.questions.length === 0 ? <p className="muted small">No question-phrased headings or FAQ items found.</p> : (
                <div className="qlist">
                  {sel.signals.questions.map((q, i) => (
                    <div className="qitem" key={i}>
                      <div className="qitem-head">
                        <Badge tone={q.direct ? "done" : "warn"}>{q.direct ? "direct answer" : q.type === "none" ? "no answer" : `${q.words} words`}</Badge>
                        <b className="qitem-q">{q.q}</b>
                      </div>
                      {q.answer && <div className="muted small qitem-a">{q.answer.slice(0, 220)}{q.answer.length > 220 ? "…" : ""}</div>}
                      {canEdit && !q.direct && <div><button className="ghost sm" disabled={Boolean(busy)} onClick={() => draft(q)}>{busy === q.q ? "Drafting..." : "Draft answer (AI)"}</button></div>}
                    </div>
                  ))}
                </div>
              )}
              {sel.faq_jsonld && (
                <>
                  <div className="section-title">FAQPage JSON-LD (generated from the visible questions)</div>
                  <textarea readOnly rows={8} className="small" style={{ width: "100%", fontFamily: "monospace" }} value={`<script type="application/ld+json">\n${JSON.stringify(sel.faq_jsonld, null, 2)}\n</script>`} onFocus={(e) => e.target.select()} />
                  <p className="muted small">Paste into the page head only if these questions and answers are visible on the page.</p>
                </>
              )}
            </div>
          </div>
        </Modal>
      )}

      <Card title="Question opportunities" actions={<Chips value={cover} onChange={setCover} options={[
        { value: "all", label: `All (${d.questions.length})` }, { value: "none", label: `Missing (${d.questions.filter((q) => q.covered === "none").length})` },
        { value: "partial", label: `Partial (${d.questions.filter((q) => q.covered === "partial").length})` }, { value: "answered", label: `Answered (${d.questions.filter((q) => q.covered === "answered").length})` },
      ]} />} flush>
        <p className="muted small" style={{ margin: "0 20px 10px" }}>Question-form searches from Search Console (90 days) and your keyword list, matched against the question headings on your pages.{!d.gsc && " Connect Search Console to see real searches here."}</p>
        {qs.length === 0 ? <Empty>No question searches found yet.</Empty> : (
          <div className="table-wrap scroll" style={{ maxHeight: 420 }}>
            <table>
              <thead><tr><th>Question</th><th>Source</th><th>Impr.</th><th>Clicks</th><th>Pos.</th><th>Coverage</th><th>Best page</th></tr></thead>
              <tbody>
                {qs.slice(0, 200).map((q) => (
                  <tr key={q.question}>
                    <td>{q.question}</td>
                    <td className="muted small nowrap">{q.source === "search_console" ? "Search Console" : "keywords"}</td>
                    <td className="muted">{q.impressions ?? "-"}</td><td className="muted">{q.clicks ?? "-"}</td><td className="muted">{q.position ?? "-"}</td>
                    <td><Badge tone={COVER[q.covered].tone}>{COVER[q.covered].label}</Badge></td>
                    <td className="small">{q.page ? <a href="#" onClick={(e) => { e.preventDefault(); openPage(q.page); }}>{q.page.replace(/^https?:\/\/[^/]+/, "") || "/"}</a> : <span className="muted">none — write a page or FAQ for it</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="stack">
        <Card title="Pages by answer readiness" flush>
          <div className="table-wrap scroll" style={{ marginTop: 14, maxHeight: 520 }}>
            <table>
              <thead><tr><th>Score</th><th>Page</th><th>Q / direct</th><th>FAQ schema</th><th>Author</th><th>Date</th></tr></thead>
              <tbody>
                {d.pages.map((p) => (
                  <tr key={p.url} onClick={() => openPage(p.url)} style={{ cursor: "pointer" }}>
                    <td><Badge tone={p.score >= 70 ? "done" : p.score >= 40 ? "med" : "high"}>{p.score}</Badge></td>
                    <td className="small">{p.url.replace(/^https?:\/\/[^/]+/, "") || "/"}{p.article_like && <span className="muted"> · article</span>}</td>
                    <td className="muted">{p.questions} / {p.direct}</td>
                    <td className="muted">{p.faq_schema ? `${p.faq_schema} Q` : p.schema_errors ? <span className="err">{p.schema_errors} errors</span> : "-"}</td>
                    <td className="muted">{p.author ? "yes" : "-"}</td><td className="muted">{p.dated ? "yes" : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="AEO issues" flush>
          {d.issues.items.length === 0 ? <Empty>No AEO issues. 🎉</Empty> : (
            <div style={{ padding: "14px 20px 20px" }}>
              <div className="issue-chips">
                {Object.entries(d.issues.counts).sort((a, b) => b[1] - a[1]).map(([t, n]) => (
                  <span className="issue-chip" key={t}>{ISSUE_LABEL[t] || t} <b>{n}</b></span>
                ))}
              </div>
              <div className="issue-list scroll" style={{ maxHeight: 520 }}>
                {d.issues.items.slice(0, 100).map((i, n) => (
                  <div className="issue-row" key={n}>
                    <Badge tone={i.severity}>{i.severity}</Badge>
                    <div className="issue-body">
                      <div className="issue-title">{ISSUE_LABEL[i.type] || i.type}</div>
                      <div className="muted small">{i.detail}</div>
                    </div>
                    <a className="small issue-url" href="#" onClick={(e) => { e.preventDefault(); openPage(i.url); }}>{i.url.replace(/^https?:\/\/[^/]+/, "") || "/"}</a>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
