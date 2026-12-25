// Integration: audit the fixture site -> AEO endpoints (scores, question coverage, FAQ JSON-LD, AI answer task) and
// GEO endpoints (readiness from the report, brand/competitors, prompts with plan limits, answers + CSV import + quota, tenancy).
import http from "node:http";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
process.env.CRAWL_DELAY_MS = "0";
process.env.CRAWL_MAX_BYTES = "200000";
process.env.AUTOCOMPLETE_ENABLED = "0";
import { loadModules, registerUser, resetDb, startApp, stopAll } from "./helpers.js";
import { startFixtureSite } from "./fixtures/site.js";

let base, A, m, site, siteId, mock, crawlHandlers, aiHandlers, promptId;
const ctx = { progress: async () => {}, log: { info() {}, warn() {}, error() {} } };

function startMockOllama() {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "qwen2.5:1.5b" }] }));
      const prompt = JSON.parse(body).messages.at(-1).content;
      const out = /answer-first/.test(prompt)
        ? { answer: "Manglik dosha matters when Mars sits in certain houses of the chart; most astrologers compare both charts and suggest remedies rather than refusing the match outright.", points: ["Mars in houses 1, 4, 7, 8 or 12", "Both partners manglik cancels the dosha", "Remedies exist"] }
        : { garbage: true };
      res.end(JSON.stringify({ model: "qwen2.5:1.5b", message: { role: "assistant", content: JSON.stringify(out) }, prompt_eval_count: 50, eval_count: 40, done_reason: "stop" }));
    });
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) })));
}

before(async () => {
  site = await startFixtureSite();
  mock = await startMockOllama();
  process.env.OLLAMA_URL = mock.url;
  m = await loadModules();
  await resetDb();
  base = await startApp();
  A = await registerUser(base);
  await A.api("POST", "/billing/change-plan", { plan_code: "pro" });
  ({ crawlHandlers } = await import("../src/workers/crawl.js"));
  ({ aiHandlers } = await import("../src/workers/ai.js"));
  const s = await A.api("POST", "/sites", { url: site.base });
  siteId = s.data.id;
  const a = await A.api("POST", `/sites/${siteId}/audit`, { max_pages: 40 });
  const job = await m.getJob(a.data.job_id);
  await crawlHandlers.audit({ ...job.payload_json, jobId: job.id, orgId: job.org_id, siteId: job.site_id }, ctx);
});
after(async () => { await stopAll(); await mock.close(); await site.close(); const c = await import("../src/seo/crawler.js"); await c.closeAgents(); });

test("AEO overview: per-page scores, issues, report snapshot and question coverage", async () => {
  await A.api("POST", `/sites/${siteId}/keywords`, { terms: "how many gunas are needed for marriage, what is kundli matching, best pizza in delhi" });
  const r = await A.api("GET", `/sites/${siteId}/aeo`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.ready, true);
  assert.ok(r.data.summary.score >= 0 && r.data.summary.pages >= 8);
  const guide = r.data.pages.find((p) => p.url.endsWith("/guide"));
  const bad = r.data.pages.find((p) => p.url.endsWith("/faq-bad"));
  assert.ok(guide && guide.score >= 60, `guide score ${guide?.score}`);
  assert.equal(guide.article_like, true);
  assert.equal(guide.author, true);
  assert.ok(guide.questions >= 4 && guide.direct >= 3);
  assert.ok(bad.schema_errors >= 1);
  assert.ok(r.data.issues.counts.aeo_question_no_answer >= 1);
  assert.ok(r.data.issues.counts.aeo_faq_schema_mismatch >= 1);
  assert.ok(r.data.issues.counts.aeo_schema_invalid >= 1);
  const q = r.data.questions;
  assert.equal(q.find((x) => x.question === "how many gunas are needed for marriage").covered, "answered");
  assert.equal(q.find((x) => x.question === "what is kundli matching").covered, "answered");
  assert.equal(q.find((x) => x.question === "best pizza in delhi"), undefined, "non-question keywords are not listed");
  // issues table + report snapshot carry the new types/scores
  const issues = await A.api("GET", `/sites/${siteId}/issues?limit=2000`);
  const types = new Set(issues.data.items.map((i) => i.type));
  for (const t of ["aeo_question_no_answer", "geo_ai_bot_blocked", "geo_no_entity_schema", "geo_no_llms_txt"]) assert.ok(types.has(t), t);
  const reps = await A.api("GET", `/sites/${siteId}/reports`);
  const rep = await A.api("GET", `/sites/${siteId}/reports/${reps.data[0].id}`);
  assert.equal(rep.data.report.aeo.score, r.data.summary.score);
  assert.ok(rep.data.report.geo.score >= 0);
  assert.ok(rep.data.report.geo.checks.find((c) => c.key === "ai_bots").ok === false);
  const recs = await A.api("GET", `/sites/${siteId}/recommendations`);
  assert.ok(recs.data.items.some((i) => i.key === "geo_entity"));
  assert.ok(recs.data.items.some((i) => i.key === "geo_setup"));
});

test("AEO page detail: checklist, question list, generated FAQ JSON-LD; AI answer-first task creates a suggestion", async () => {
  const d = await A.api("GET", `/sites/${siteId}/aeo/page?url=${encodeURIComponent(site.base + "/guide")}`);
  assert.equal(d.status, 200, JSON.stringify(d.data));
  assert.ok(d.data.checks.length >= 10);
  assert.ok(d.data.signals.questions.some((q) => /manglik/.test(q.q) && !q.direct));
  assert.equal(d.data.faq_jsonld["@type"], "FAQPage");
  assert.ok(d.data.faq_jsonld.mainEntity.length >= 3);
  assert.equal((await A.api("GET", `/sites/${siteId}/aeo/page?url=${encodeURIComponent(site.base + "/nope")}`)).status, 404);

  const t = await A.api("POST", `/sites/${siteId}/ai/answer`, { url: `${site.base}/guide`, question: "Does manglik dosha matter?" });
  assert.equal(t.status, 202, JSON.stringify(t.data));
  const job = await m.getJob(t.data.job_id);
  const out = await aiHandlers.task({ ...job.payload_json, jobId: job.id, orgId: job.org_id, siteId: job.site_id }, ctx);
  assert.equal(out.suggestions, 1);
  const sug = await A.api("GET", `/sites/${siteId}/suggestions?status=proposed`);
  const s = sug.data.find((x) => x.type === "answer");
  assert.ok(s, "answer suggestion exists");
  assert.equal(s.payload.question, "Does manglik dosha matter?");
  assert.equal(s.payload.points.length, 3);
  assert.equal(s.page_url, `${site.base}/guide`);
});

test("GEO: brand, competitors, prompts, answers with analysis, metrics, CSV import, quota and tenancy", async () => {
  const g0 = await A.api("GET", `/sites/${siteId}/geo`);
  assert.equal(g0.status, 200, JSON.stringify(g0.data));
  assert.ok(g0.data.readiness.score >= 0);
  assert.ok(g0.data.readiness.bots.find((b) => b.ua === "GPTBot").allowed === false);
  assert.equal(g0.data.prompts.length, 0);
  assert.equal(g0.data.limits.geo_prompts, 100);

  assert.equal((await A.api("PUT", `/sites/${siteId}/geo/brand`, { brand: "Fixture Astro", aliases: "fixtureastro, Fixture" })).status, 200);
  assert.equal((await A.api("POST", `/sites/${siteId}/geo/competitors`, { name: "AstroTalk", domains: "astrotalk.com", aliases: "Astro Talk" })).status, 201);
  assert.equal((await A.api("POST", `/sites/${siteId}/geo/competitors`, { name: "AstroTalk" })).status, 409);

  const p = await A.api("POST", `/sites/${siteId}/geo/prompts`, { prompts: "Best online kundli matching service in India?\nWhich app is good for kundli matching?\nBest online kundli matching service in India?\nx" });
  assert.equal(p.status, 201, JSON.stringify(p.data));
  assert.equal(p.data.added, 2);
  const g1 = await A.api("GET", `/sites/${siteId}/geo`);
  assert.equal(g1.data.prompts.length, 2);
  assert.equal(g1.data.brand.name, "Fixture Astro");
  assert.deepEqual(g1.data.brand.aliases, ["fixtureastro", "Fixture"]);
  promptId = g1.data.prompts[0].id;

  const ans = await A.api("POST", `/sites/${siteId}/geo/answers`, {
    prompt_id: promptId, engine: "ChatGPT",
    answer: `Popular choices:\n1. AstroTalk (https://astrotalk.com) - large marketplace\n2. Fixture Astro - free matching at ${site.base.replace(/:\d+$/, "")}/guide\n3. GaneshaSpeaks`,
  });
  assert.equal(ans.status, 201, JSON.stringify(ans.data));
  assert.equal(ans.data.analysis.brand.mentioned, true);
  assert.equal(ans.data.analysis.brand.rank, 2);
  assert.equal(ans.data.analysis.competitors[0].rank, 1);
  assert.equal(ans.data.analysis.competitors[0].cited, true);
  assert.equal((await A.api("POST", `/sites/${siteId}/geo/answers`, { prompt_id: promptId, engine: "chatgpt", answer: `Popular choices:\n1. AstroTalk (https://astrotalk.com) - large marketplace\n2. Fixture Astro - free matching at ${site.base.replace(/:\d+$/, "")}/guide\n3. GaneshaSpeaks` })).status, 409, "identical answer is a duplicate");
  const a2 = await A.api("POST", `/sites/${siteId}/geo/answers`, { prompt_id: promptId, engine: "gemini", answer: "You can use AstroTalk or GaneshaSpeaks for kundli matching online. Both are widely used in India.", collected_at: "2026-10-01" });
  assert.equal(a2.status, 201);
  assert.equal(a2.data.analysis.brand.mentioned, false);
  assert.equal((await A.api("POST", `/sites/${siteId}/geo/answers`, { prompt_id: 999999, engine: "chatgpt", answer: "x".repeat(30) })).status, 404);

  const csv = `prompt,engine,answer,collected_at\n"Which app is good for kundli matching?",Perplexity,"Fixture Astro offers a free tool [1]. Sources: [1] ${site.base.replace(/:\d+$/, "")}/",2026-10-10\nBrand new prompt from csv?,Claude,"Try fixtureastro or AstroTalk for this.",\nBrand new prompt from csv?,Claude,"Try fixtureastro or AstroTalk for this.",\n`;
  const imp = await A.api("POST", `/sites/${siteId}/geo/import`, { csv });
  assert.equal(imp.status, 200, JSON.stringify(imp.data));
  assert.equal(imp.data.imported, 2);
  assert.equal(imp.data.created_prompts, 1);
  assert.equal(imp.data.skipped.length, 1);
  assert.equal(imp.data.skipped[0].reason, "duplicate answer");

  const g2 = await A.api("GET", `/sites/${siteId}/geo`);
  assert.equal(g2.data.metrics.total.answers, 4);
  assert.equal(g2.data.metrics.total.mentioned, 3);
  assert.equal(g2.data.metrics.total.cited, 2);
  const byEngine = Object.fromEntries(g2.data.metrics.by_engine.map((e) => [e.engine, e]));
  assert.equal(byEngine.chatgpt.mentioned, 1);
  assert.equal(byEngine.gemini.mentioned, 0);
  assert.equal(byEngine.perplexity.cited, 1);
  const sov = Object.fromEntries(g2.data.metrics.share_of_voice.map((v) => [v.name, v]));
  assert.equal(sov["Fixture Astro"].answers, 3);
  assert.equal(sov.AstroTalk.answers, 3);
  assert.ok(g2.data.metrics.cited_domains.some((d) => d.name === "astrotalk.com"));
  assert.equal(g2.data.prompts.length, 3);
  assert.ok(g2.data.recent.length === 4 && g2.data.recent.every((r) => r.excerpt));
  const list = await A.api("GET", `/sites/${siteId}/geo/answers?engine=chatgpt`);
  assert.equal(list.data.length, 1);
  const full = await A.api("GET", `/sites/${siteId}/geo/answers/${list.data[0].id}`);
  assert.ok(/AstroTalk/.test(full.data.answer_text));
  const usage = await A.api("GET", "/billing");
  assert.equal(usage.data.usage.geo_answers.used, 4);
  assert.equal(usage.data.usage.geo_answers.reserved, 0);

  // re-analysis after alias change updates stored rows
  assert.equal((await A.api("PUT", `/sites/${siteId}/geo/brand`, { brand: "GaneshaSpeaks", aliases: "" })).status, 200);
  const re = await A.api("POST", `/sites/${siteId}/geo/reanalyze`);
  assert.equal(re.data.reanalyzed, 4);
  const g3 = await A.api("GET", `/sites/${siteId}/geo`);
  assert.equal(g3.data.metrics.total.mentioned, 3, "GaneshaSpeaks is named in two answers; a third cites the site domain, which also counts as a mention");

  // pause / delete prompts; tenancy: another org sees nothing and cannot modify
  assert.equal((await A.api("PATCH", `/sites/${siteId}/geo/prompts/${promptId}`, { active: false })).status, 200);
  const B = await registerUser(base);
  assert.equal((await B.api("GET", `/sites/${siteId}/geo`)).status, 404);
  assert.equal((await B.api("DELETE", `/sites/${siteId}/geo/prompts/${promptId}`)).status, 404);
  assert.equal((await B.api("POST", `/sites/${siteId}/geo/answers`, { prompt_id: promptId, engine: "chatgpt", answer: "x".repeat(30) })).status, 404);
  const del = await A.api("DELETE", `/sites/${siteId}/geo/prompts/${promptId}`);
  assert.equal(del.status, 200);
  assert.equal((await A.api("GET", `/sites/${siteId}/geo`)).data.metrics.total.answers, 2, "answers cascade with the prompt");

  // free plan: 5 prompts max -> 402, viewer role cannot write
  assert.equal((await A.api("POST", "/billing/change-plan", { plan_code: "free" })).status, 200);
  const many = await A.api("POST", `/sites/${siteId}/geo/prompts`, { prompts: Array.from({ length: 6 }, (_, i) => `Prompt number ${i} about kundli?`) });
  assert.equal(many.status, 402);
  assert.equal(many.data.metric, "geo_prompts");
  const log = await A.api("GET", "/audit-log?limit=200");
  const actions = new Set(log.data.map((l) => l.action));
  for (const a of ["geo.brand.update", "geo.competitor.add", "geo.prompts.add", "geo.answer.add", "geo.import", "geo.reanalyze", "geo.prompt.delete"]) assert.ok(actions.has(a), a);
});
