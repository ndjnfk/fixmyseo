// AEO (answer engine optimisation): per-page answer readiness, question coverage from Search Console, FAQ JSON-LD generator.
// Everything here is read-only over the latest audit; the signals were computed by the crawl worker (seo/aeo.js).
import { z } from "zod";
import { db, json, one } from "../db.js";
import { isPrivatePath, normalizeUrl } from "../lib/url.js";
import { auth, ownSite, wrap } from "../middleware/auth.js";
import { aeoScore, aeoSummary, isArticleLike, isQuestion, matchQuestion } from "../seo/aeo.js";
import { buildFaqJsonLd } from "../seo/schema.js";

async function latestRows(siteId) {
  const run = await one("SELECT id, finished_at FROM crawl_runs WHERE site_id=? AND status='done' ORDER BY id DESC LIMIT 1", [siteId]);
  if (!run) return { run: null, rows: [] };
  const [rows] = await db.query(
    "SELECT url, title, word_count, inlinks, aeo_score, aeo_json, text_excerpt FROM pages WHERE run_id=? AND site_id=? AND status='200' ORDER BY inlinks DESC LIMIT 3000", [run.id, siteId]);
  return {
    run,
    rows: rows.filter((r) => !isPrivatePath(r.url)).map((r) => ({ ...r, status: 200, aeo: json(r.aeo_json), text: r.text_excerpt || "", aeo_json: undefined, text_excerpt: undefined })),
  };
}

/** Question-form searches (Search Console, 90 days) + question keywords, matched against the pages' question headings. */
async function questionCoverage(site, rows) {
  const out = new Map();
  if (site.gsc_property) {
    const [q] = await db.query(
      `SELECT query, SUM(impressions) impressions, SUM(clicks) clicks, ROUND(SUM(position*impressions)/GREATEST(SUM(impressions),1),1) position
       FROM gsc_daily WHERE site_id=? AND date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY) GROUP BY query HAVING impressions >= 3 ORDER BY impressions DESC LIMIT 3000`, [site.id]);
    for (const r of q) if (isQuestion(r.query) && out.size < 150) out.set(r.query.toLowerCase(), { question: r.query, source: "search_console", impressions: Number(r.impressions), clicks: Number(r.clicks), position: Number(r.position) });
  }
  const [kw] = await db.query("SELECT term, demand, priority FROM keywords WHERE site_id=? AND status<>'ignored' ORDER BY priority DESC LIMIT 1000", [site.id]);
  for (const k of kw) if (isQuestion(k.term) && !out.has(k.term.toLowerCase()) && out.size < 200) out.set(k.term.toLowerCase(), { question: k.term, source: "keywords", impressions: null, clicks: null, position: null, priority: k.priority });
  return [...out.values()].map((q) => ({ ...q, ...matchQuestion(q.question, rows) }))
    .sort((a, b) => (a.covered === "answered") - (b.covered === "answered") || (b.impressions || 0) - (a.impressions || 0));
}

export function aeoRoutes(app) {
  app.get("/sites/:id/aeo", auth, wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const { run, rows } = await latestRows(site.id);
    if (!run) return res.json({ ready: false, pages: [], questions: [], issues: { counts: {}, items: [] } });
    const withAeo = rows.filter((r) => r.aeo);
    const [issues] = await db.query("SELECT type, severity, url, detail FROM issues WHERE run_id=? AND type LIKE 'aeo%' ORDER BY FIELD(severity,'high','med','low'), type LIMIT 1000", [run.id]);
    const counts = {};
    for (const i of issues) counts[i.type] = (counts[i.type] || 0) + 1;
    const pages = withAeo.map((r) => ({
      url: r.url, title: r.title, words: r.word_count, inlinks: r.inlinks, score: r.aeo_score ?? aeoScore(r).score, article_like: isArticleLike(r),
      questions: r.aeo.question_count, direct: r.aeo.direct_count, faq_schema: r.aeo.schema?.faq_count || 0, schema_errors: r.aeo.schema?.errors?.length || 0,
      author: Boolean(r.aeo.author), dated: Boolean(r.aeo.date_modified || r.aeo.date_published), lists: r.aeo.lists + r.aeo.tables,
    })).sort((a, b) => a.score - b.score || b.inlinks - a.inlinks);
    res.json({
      ready: true, run_id: run.id, audited_at: run.finished_at, legacy: rows.length > 0 && withAeo.length === 0,
      summary: aeoSummary(withAeo), issues: { counts, items: issues.slice(0, 300) }, pages: pages.slice(0, 500),
      questions: await questionCoverage(site, withAeo), gsc: Boolean(site.gsc_property),
    });
  }));

  app.get("/sites/:id/aeo/page", auth, wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const { url } = z.object({ url: z.string().url().max(1000) }).parse(req.query);
    const run = await one("SELECT id FROM crawl_runs WHERE site_id=? AND status='done' ORDER BY id DESC LIMIT 1", [site.id]);
    if (!run) return res.status(409).json({ error: "run an audit first" });
    const n = normalizeUrl(url) || url;
    const p = await one("SELECT url, title, h1, word_count, inlinks, aeo_score, aeo_json FROM pages WHERE run_id=? AND site_id=? AND url IN (?, ?) AND status='200' LIMIT 1", [run.id, site.id, n, url]);
    if (!p) return res.status(404).json({ error: "page not found in the latest audit" });
    const aeo = json(p.aeo_json);
    if (!aeo) return res.status(409).json({ error: "this audit predates AEO; re-run the audit" });
    const row = { ...p, status: 200, aeo };
    const score = aeoScore(row);
    const pairs = aeo.questions.filter((q) => q.answer && q.words >= 8).map((q) => ({ question: q.q, answer: q.answer }));
    res.json({
      url: p.url, title: p.title, h1: p.h1, words: p.word_count, inlinks: p.inlinks, ...score,
      signals: aeo, faq_jsonld: buildFaqJsonLd(pairs),
    });
  }));
}
