// GEO (Generative Engine Optimisation): (1) readiness = is the site citable by AI answer engines (crawl-based, deterministic);
// (2) tracking = analyse collected AI answers for brand / competitor mentions and citations. No scraping, no LLM.
import crypto from "node:crypto";
import robotsParser from "robots-parser";
import { hostOf, pathOf, isPrivatePath } from "../lib/url.js";
import { aeoScore, isArticleLike } from "./aeo.js";

export const AI_BOTS = [
  { ua: "GPTBot", owner: "OpenAI (ChatGPT training)" },
  { ua: "OAI-SearchBot", owner: "OpenAI (ChatGPT search)" },
  { ua: "ChatGPT-User", owner: "OpenAI (ChatGPT browsing)" },
  { ua: "ClaudeBot", owner: "Anthropic (Claude)" },
  { ua: "PerplexityBot", owner: "Perplexity" },
  { ua: "Google-Extended", owner: "Google (Gemini training)" },
  { ua: "Applebot-Extended", owner: "Apple Intelligence" },
  { ua: "CCBot", owner: "Common Crawl (used by many AI labs)" },
  { ua: "meta-externalagent", owner: "Meta AI" },
  { ua: "Bytespider", owner: "ByteDance" },
];
export const ENGINES = ["chatgpt", "gemini", "perplexity", "claude", "copilot", "google_ai_overview", "other"];

const ABOUT = /^\/(about|about-us|about-me|our-story|team|who-we-are)\/?$/i;
const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();

/** Which AI crawlers does robots.txt block from the site root? Pure function over the robots text. */
export function aiBotAccess(base, robotsText) {
  const parser = robotsParser(`${base}/robots.txt`, robotsText || "");
  return AI_BOTS.map((b) => ({ ...b, allowed: robotsText ? parser.isAllowed(`${base}/`, b.ua) !== false : true }));
}

/**
 * Site-level GEO readiness: { score, checks, issues }. rows must carry `aeo` (analyze.js) for entity/author/freshness checks.
 * Checks that do not apply (no article pages) are excluded from the total.
 */
export function geoReadiness({ rows, base, robotsText = "", llms = { present: false }, brand = "" }) {
  const ok = rows.filter((r) => r.status === 200 && !isPrivatePath(r.url));
  const home = ok.find((r) => pathOf(r.url) === "/") || ok[0];
  const articles = ok.filter(isArticleLike);
  const bots = aiBotAccess(base, robotsText);
  const blocked = bots.filter((b) => !b.allowed);
  const entity = home?.aeo?.schema?.entity || null;
  const brandName = (brand || hostOf(base)?.split(".")[0] || "").toLowerCase();
  const titled = ok.filter((r) => (r.title || "").toLowerCase().includes(brandName)).length;
  const scores = ok.map((r) => r.aeo_score ?? (r.aeo ? aeoScore(r).score : 0));
  const avgAeo = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
  const share = (list, fn) => (list.length ? list.filter(fn).length / list.length : 0);

  const checks = [];
  const issues = [];
  const add = (key, ok, weight, label, detail, fix, applies = true) => { if (applies) checks.push({ key, ok: Boolean(ok), weight, label, detail, fix }); };
  const issue = (type, severity, url, detail) => issues.push({ type, severity, url, detail: String(detail).slice(0, 500) });

  add("ai_bots", blocked.length === 0, 15, "AI crawlers allowed in robots.txt",
    blocked.length ? `Blocked: ${blocked.map((b) => b.ua).join(", ")}` : "No AI crawler is blocked",
    "Blocking GPTBot, ClaudeBot or PerplexityBot keeps you out of their answers. Allow them unless you deliberately opt out.");
  if (blocked.length) issue("geo_ai_bot_blocked", "low", `${base}/robots.txt`, `robots.txt blocks ${blocked.map((b) => `${b.ua} (${b.owner})`).join(", ")}. This is a business choice: blocked engines cannot cite the site.`);

  add("llms_txt", llms.present, 8, "/llms.txt present", llms.present ? "Found" : "Not found",
    "Publish /llms.txt: a short Markdown summary of what the site is, its key pages and who it is for.");
  if (!llms.present) issue("geo_no_llms_txt", "low", `${base}/llms.txt`, "no llms.txt; AI engines use it to understand the site quickly");

  add("entity_schema", Boolean(entity), 15, "Organization / Person schema on the homepage", entity ? `${entity.type}: ${entity.name || "(no name)"}` : "None",
    "Add Organization (or LocalBusiness / Person) JSON-LD on the homepage with name, url, logo, description and sameAs.");
  if (!entity && home) issue("geo_no_entity_schema", "med", home.url, "homepage has no Organization/LocalBusiness/Person JSON-LD; AI engines cannot resolve the brand as an entity");
  add("entity_same_as", entity?.same_as >= 2, 8, "Entity links to its profiles (sameAs)", entity ? `${entity.same_as} sameAs link(s)` : "n/a",
    "Add sameAs links to your social profiles, Wikipedia/Wikidata, Google Business and directories.", Boolean(entity));
  if (entity && entity.same_as < 2) issue("geo_entity_no_sameas", "low", home.url, `${entity.type} schema has ${entity.same_as} sameAs link(s); add social, Wikidata and directory profiles`);
  add("entity_details", entity?.has_description && entity?.has_logo, 5, "Entity has description and logo", entity ? `description ${entity.has_description ? "yes" : "no"}, logo ${entity.has_logo ? "yes" : "no"}` : "n/a",
    "Give the Organization schema a one-sentence description and a logo URL.", Boolean(entity));

  const about = ok.find((r) => ABOUT.test(pathOf(r.url)));
  add("about_page", Boolean(about), 8, "About page exists", about ? about.url : "Not found", "Create an About page that states who runs the site, experience and contact details.");
  add("brand_in_titles", share(ok, (r) => (r.title || "").toLowerCase().includes(brandName)) >= 0.5, 5, "Brand name consistent in titles",
    `${titled}/${ok.length} titles mention "${brandName}"`, "End every title with the brand name so engines link pages to the entity.", Boolean(brandName));
  add("direct_answers", avgAeo >= 60, 12, "Pages answer questions directly (AEO score)", `Average AEO score ${avgAeo}/100`, "Open the AEO tab and fix the lowest-scoring pages first.");
  add("author_coverage", share(articles, (r) => r.aeo?.author) >= 0.5, 10, "Articles name their author", `${articles.filter((r) => r.aeo?.author).length}/${articles.length} articles`,
    "Add a byline and Person schema on guides and blog posts.", articles.length > 0);
  add("freshness", share(articles, (r) => r.aeo?.date_modified || r.aeo?.date_published) >= 0.5, 8, "Articles show a date", `${articles.filter((r) => r.aeo?.date_modified || r.aeo?.date_published).length}/${articles.length} articles`,
    "Show published / updated dates and keep dateModified accurate.", articles.length > 0);
  add("evidence", share(articles, (r) => (r.aeo?.external_links || 0) + (r.aeo?.stats || 0) + (r.aeo?.evidence_words || 0) >= 1) >= 0.3, 6, "Articles cite facts or sources",
    `${articles.filter((r) => (r.aeo?.external_links || 0) + (r.aeo?.stats || 0) + (r.aeo?.evidence_words || 0) >= 1).length}/${articles.length} articles`,
    "Quote specific numbers and link to the sources; engines prefer verifiable statements.", articles.length > 0);

  const total = checks.reduce((s, c) => s + c.weight, 0) || 1;
  const got = checks.reduce((s, c) => s + (c.ok ? c.weight : 0), 0);
  return { score: Math.round((100 * got) / total), checks, issues, bots, avg_aeo: avgAeo, articles: articles.length };
}

// ---------- answer analysis ----------

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const DOMAIN_RE = /(?<![\w@.-])((?:[a-z0-9-]+\.)+(?:com|in|org|net|io|co|ai|app|dev|info|biz|edu|gov|me|us|uk|ca|au|de|fr|xyz|shop|store|online|site|tech|news|co\.in|org\.in|net\.in|ac\.in|gov\.in))(?![\w-])/gi;
const LIST_RE = /^\s*(?:\d+[.)]|[-*•▪]|#{1,3})\s+(.+)$/;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const compact = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
export const hostKey = (h) => String(h || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#:]/)[0];

function lev1(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Find every occurrence of an entity (name + aliases, exact word match, compact form, or 1-typo on long single words). */
function findEntity(lower, tokens, entity) {
  const names = [entity.name, ...(entity.aliases || [])].map((n) => clean(n).toLowerCase()).filter((n) => n.length >= 2);
  let count = 0, first = -1;
  for (const n of names) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${esc(n)}(?![\\p{L}\\p{N}])`, "giu");
    for (const m of lower.matchAll(re)) { count++; if (first < 0 || m.index < first) first = m.index; }
    if (!count && n.length >= 6) {
      const c = compact(n);
      if (/\s|-|\./.test(n)) {
        const idx = compact(lower).indexOf(c);
        if (idx >= 0) { count++; first = first < 0 ? Math.min(lower.length - 1, Math.round(idx * (lower.length / Math.max(1, compact(lower).length)))) : first; }
      } else {
        for (const t of tokens) if (t.text.length >= 6 && lev1(t.text, c)) { count++; if (first < 0) first = t.index; }
      }
    }
  }
  return { count, first };
}

/**
 * analyzeAnswer(text, { brand: {name, aliases, domains}, competitors: [{name, aliases, domains}] })
 * -> { brand: {mentioned, mentions, position, rank, cited, cited_urls}, competitors: [...], cited_domains, urls, list_items, chars }
 */
export function analyzeAnswer(text, { brand, competitors = [] }) {
  const raw = String(text || "").slice(0, 50_000);
  const lower = raw.toLowerCase();
  const tokens = [];
  for (const m of lower.matchAll(/[\p{L}\p{N}]+/gu)) tokens.push({ text: m[0], index: m.index });
  const urls = [...new Set((raw.match(URL_RE) || []).map((u) => u.replace(/[.,;:!?]+$/, "")))].slice(0, 100);
  const domains = new Set(urls.map(hostKey));
  for (const m of lower.matchAll(DOMAIN_RE)) domains.add(hostKey(m[1]));
  const cited = [...domains].filter(Boolean).slice(0, 100);
  const items = raw.split(/\r?\n/).map((l) => l.match(LIST_RE)?.[1]).filter(Boolean);

  const one = (entity) => {
    const f = findEntity(lower, tokens, entity);
    const keys = (entity.domains || []).map(hostKey).filter(Boolean);
    const citedUrls = urls.filter((u) => keys.some((k) => hostKey(u) === k || hostKey(u).endsWith(`.${k}`)));
    const isCited = citedUrls.length > 0 || cited.some((d) => keys.some((k) => d === k || d.endsWith(`.${k}`)));
    const names = [entity.name, ...(entity.aliases || [])].map((n) => clean(n).toLowerCase()).filter(Boolean);
    const rankIdx = items.findIndex((it) => { const l = it.toLowerCase(); return names.some((n) => l.includes(n)); });
    const mentioned = f.count > 0 || isCited;
    return {
      name: entity.name, mentioned, mentions: f.count,
      position: mentioned && f.first >= 0 ? Math.min(100, Math.round((100 * f.first) / Math.max(1, lower.length))) : null,
      rank: rankIdx >= 0 ? rankIdx + 1 : null, cited: isCited, cited_urls: citedUrls.slice(0, 10),
    };
  };
  const b = one(brand);
  const comps = competitors.map(one);
  return { brand: b, competitors: comps, cited_domains: cited, urls: urls.slice(0, 30), list_items: items.length, chars: raw.length };
}

export const answerHash = (text) => crypto.createHash("md5").update(clean(text).toLowerCase()).digest("hex");
export const promptHash = (text) => crypto.createHash("md5").update(clean(text).toLowerCase()).digest("hex");

/** Minimal RFC-4180 CSV parser: quotes, escaped quotes, newlines inside quotes. Returns array of objects keyed by the header row. */
export function parseCsv(text, { maxRows = 500 } = {}) {
  const rows = [];
  let row = [], cell = "", q = false;
  const src = String(text || "").replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = ""; if (row.some((c) => c.trim())) rows.push(row); row = [];
      if (rows.length > maxRows) break;
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); if (row.some((c) => c.trim())) rows.push(row); }
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  return rows.slice(1, maxRows + 1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])));
}

/** Normalise an engine label from user input / CSV ("ChatGPT", "Google AI Overview", "perplexity.ai") to our enum. */
export function normalizeEngine(v) {
  const s = clean(v).toLowerCase();
  if (/chat\s?gpt|openai/.test(s)) return "chatgpt";
  if (/gemini|bard/.test(s)) return "gemini";
  if (/perplexity/.test(s)) return "perplexity";
  if (/claude|anthropic/.test(s)) return "claude";
  if (/copilot|bing/.test(s)) return "copilot";
  if (/overview|sge|google/.test(s)) return "google_ai_overview";
  return ENGINES.includes(s) ? s : "other";
}
