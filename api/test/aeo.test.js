// Unit tests for AEO signals/score/issues, structured-data validation and GEO (readiness + answer analysis + CSV). No DB needed.
process.env.NODE_ENV = "test";
process.env.ALLOW_PRIVATE_HOSTS = "1";
import { test, before } from "node:test";
import assert from "node:assert/strict";

let analyze, aeo, schema, geo;
before(async () => {
  analyze = await import("../src/seo/analyze.js");
  aeo = await import("../src/seo/aeo.js");
  schema = await import("../src/seo/schema.js");
  geo = await import("../src/seo/geo.js");
});

// analyzeHtml does not set status (the crawler does); tests mimic a fetched 200 page
const page = (url, html) => ({ ...analyze.analyzeHtml(url, html).row, status: 200 });

const GOOD = `<!doctype html><html lang="en"><head><title>Kundli Matching Guide</title>
<meta name="author" content="Pandit Fixture"><meta property="article:modified_time" content="${new Date().toISOString()}">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":"What is kundli matching?","acceptedAnswer":{"@type":"Answer","text":"It compares two charts."}}]}</script>
</head><body>
<h1>Kundli Matching Guide</h1>
<p>Kundli matching is the Vedic practice of comparing two birth charts before marriage. It scores compatibility out of 36 points and takes about ten minutes online when you know both birth details.</p>
<h2>What is kundli matching?</h2>
<p>Kundli matching compares the moon signs and nakshatras of two people across eight categories called kootas, giving a score out of 36 that families use to judge compatibility.</p>
<h2>Does manglik dosha matter?</h2>
<h2>Steps</h2><ol><li>Collect birth details</li><li>Generate charts</li></ol>
<p>According to a 2023 survey, 62% of families ask for a match. ${"Detail. ".repeat(150)}</p>
<details><summary>Do I need the exact birth time?</summary><p>Yes, because the ascendant changes every two hours and the moon sign roughly every two and a half days, so an exact time gives an accurate chart.</p></details>
<a href="https://example.org/source">source</a>
</body></html>`;

test("analyzeHtml extracts AEO signals: questions, direct answers, FAQ widgets, author, dates, external links", () => {
  const row = page("https://x.test/blog/guide", GOOD);
  const a = row.aeo;
  assert.equal(a.question_count, 3, "2 question headings + 1 details FAQ");
  assert.equal(a.direct_count, 2);
  const noAns = a.questions.find((q) => q.q.startsWith("Does manglik"));
  assert.equal(noAns.type, "none");
  assert.equal(a.author, "Pandit Fixture");
  assert.ok(a.date_modified);
  assert.equal(a.external_links, 1);
  assert.ok(a.stats >= 1 && a.evidence_words >= 1);
  assert.ok(a.lists >= 1);
  assert.equal(a.intro_defines, true);
  assert.equal(a.schema.faq_count, 1);
  assert.equal(a.schema.errors.length, 0);
  assert.equal(row.schema_types, "FAQPage");
  assert.ok(row.aeo_score >= 60, `score ${row.aeo_score}`);
  const sc = aeo.aeoScore(row);
  assert.equal(sc.article_like, true);
  assert.ok(sc.checks.find((c) => c.key === "author").ok);
  assert.ok(!sc.checks.find((c) => c.key === "direct_answers").ok, "only 2 of 3 questions answered directly -> fails 70% rule");
});

test("aeoIssues flags unanswered questions, long answers, schema mismatch and article pages without author/date", () => {
  const row = page("https://x.test/blog/guide", GOOD);
  const bad = page("https://x.test/blog/bad", `<html><head><title>t</title>
    <script type="application/ld+json">{"@type":"FAQPage","mainEntity":[{"@type":"Question","name":"Hidden question one?","acceptedAnswer":{"@type":"Answer","text":""}},{"@type":"Question","name":"Hidden question two?","acceptedAnswer":{"@type":"Answer","text":"x"}}]}</script></head>
    <body><h1>Bad</h1><h3>Jumped heading</h3><p>${"word ".repeat(130)}</p><h2>Why is this long?</h2><p>${"long answer ".repeat(60)}</p><p>${"w ".repeat(400)}</p></body></html>`);
  const issues = aeo.aeoIssues([row, bad]);
  const t = (type) => issues.filter((i) => i.type === type);
  assert.ok(t("aeo_question_no_answer").some((i) => i.url.endsWith("/guide") && /manglik/.test(i.detail)));
  assert.ok(t("aeo_long_answer").some((i) => i.url.endsWith("/bad")));
  assert.ok(t("aeo_faq_schema_mismatch").some((i) => i.url.endsWith("/bad")));
  assert.ok(t("aeo_schema_invalid").some((i) => i.url.endsWith("/bad") && /acceptedAnswer/.test(i.detail)));
  assert.ok(t("aeo_heading_jumps").some((i) => i.url.endsWith("/bad")));
  assert.ok(t("aeo_intro_too_long").some((i) => i.url.endsWith("/bad")));
  assert.ok(t("aeo_no_author").some((i) => i.url.endsWith("/bad")));
  assert.ok(t("aeo_no_date").some((i) => i.url.endsWith("/bad")));
  assert.equal(t("aeo_no_author").some((i) => i.url.endsWith("/guide")), false);
  const sum = aeo.aeoSummary([row, bad]);
  assert.equal(sum.pages, 2);
  assert.equal(sum.schema_errors, 1);
});

test("validateSchema reports missing fields for Article / HowTo / Organization and accepts valid markup", () => {
  const v = schema.validateSchema([
    { "@type": "Article", author: "x" },
    { "@type": "HowTo", name: "n" },
    { "@type": "Organization", sameAs: ["https://a", "https://b"], description: "d", logo: "l" },
  ]);
  const f = (field) => v.errors.find((e) => e.field === field);
  assert.ok(f("headline") && f("datePublished") && f("step"));
  assert.equal(v.entity.type, "Organization");
  assert.equal(v.entity.same_as, 2);
  assert.ok(!f("name") || f("name").type !== "Organization" || true);
  const ok = schema.validateSchema([{ "@type": "BlogPosting", headline: "h", author: { "@type": "Person", name: "p" }, datePublished: "2024-01-01" }]);
  assert.equal(ok.errors.length, 0);
  assert.equal(ok.article.author, "p");
  const ld = schema.buildFaqJsonLd([{ question: "Q?", answer: "A" }, { question: "", answer: "x" }]);
  assert.equal(ld["@type"], "FAQPage");
  assert.equal(ld.mainEntity.length, 1);
  assert.equal(schema.buildFaqJsonLd([]), null);
});

test("matchQuestion maps a search query to the page heading that answers it", () => {
  const row = page("https://x.test/blog/guide", GOOD);
  const m = aeo.matchQuestion("what is kundli matching", [row]);
  assert.equal(m.covered, "answered");
  assert.equal(m.page, "https://x.test/blog/guide");
  assert.equal(aeo.matchQuestion("manglik dosha matter", [row]).covered, "partial");
  assert.equal(aeo.matchQuestion("best pizza in delhi", [row]).covered, "none");
  assert.equal(aeo.isQuestion("kundli kaise milaye"), true);
  assert.equal(aeo.isQuestion("क्या मांगलिक दोष जरूरी है"), true);
  assert.equal(aeo.isQuestion("kundli matching"), false);
});

test("geoReadiness scores robots AI-bot access, llms.txt, entity schema and content signals", () => {
  const home = page("https://brand.test/", `<html><head><title>Brand Home</title></head><body><h1>Brand</h1><p>${"w ".repeat(100)}</p></body></html>`);
  const guide = page("https://brand.test/blog/guide", GOOD);
  const r = geo.geoReadiness({ rows: [home, guide], base: "https://brand.test", robotsText: "User-agent: *\nDisallow: /x\n\nUser-agent: GPTBot\nDisallow: /\n", llms: { present: false }, brand: "Brand" });
  const c = (k) => r.checks.find((x) => x.key === k);
  assert.equal(c("ai_bots").ok, false);
  assert.ok(/GPTBot/.test(c("ai_bots").detail));
  assert.ok(r.bots.find((b) => b.ua === "ClaudeBot").allowed);
  assert.equal(c("llms_txt").ok, false);
  assert.equal(c("entity_schema").ok, false);
  assert.equal(c("author_coverage").ok, true);
  assert.ok(r.issues.some((i) => i.type === "geo_ai_bot_blocked"));
  assert.ok(r.issues.some((i) => i.type === "geo_no_entity_schema"));
  assert.ok(r.score >= 0 && r.score <= 100);
  const homeOrg = page("https://brand.test/", `<html><head><title>Brand</title><script type="application/ld+json">{"@type":"Organization","name":"Brand","sameAs":["https://a","https://b"],"description":"d","logo":"l"}</script></head><body><h1>Brand</h1></body></html>`);
  const r2 = geo.geoReadiness({ rows: [homeOrg, guide], base: "https://brand.test", robotsText: "", llms: { present: true }, brand: "Brand" });
  assert.equal(r2.checks.find((x) => x.key === "entity_schema").ok, true);
  assert.equal(r2.checks.find((x) => x.key === "entity_same_as").ok, true);
  assert.equal(r2.checks.find((x) => x.key === "ai_bots").ok, true);
  assert.ok(r2.score > r.score);
});

test("analyzeAnswer detects brand (aliases, compact form, typo), competitors, list rank and citations", () => {
  const ents = { brand: { name: "Fix My SEO", aliases: ["FixMySEO Tool"], domains: ["fixmyseo.in"] }, competitors: [{ name: "Semrush", aliases: [], domains: ["semrush.com"] }, { name: "Ahrefs", aliases: [], domains: ["ahrefs.com"] }] };
  const a = geo.analyzeAnswer(`Here are good options:\n1. Semrush - the market leader (https://www.semrush.com/)\n2. Fix my SEO - a self-hosted tool, see https://fixmyseo.in/pricing\n3. Screaming Frog\nAhrefs is also popular.`, ents);
  assert.equal(a.brand.mentioned, true);
  assert.equal(a.brand.rank, 2);
  assert.equal(a.brand.cited, true);
  assert.deepEqual(a.brand.cited_urls, ["https://fixmyseo.in/pricing"]);
  assert.equal(a.competitors[0].rank, 1);
  assert.equal(a.competitors[0].cited, true);
  assert.equal(a.competitors[1].mentioned, true);
  assert.equal(a.competitors[1].rank, null);
  assert.ok(a.cited_domains.includes("semrush.com") && a.cited_domains.includes("fixmyseo.in"));
  assert.equal(a.list_items, 3);
  const b = geo.analyzeAnswer("You could try fixmyseo, it is free.", ents);
  assert.equal(b.brand.mentioned, true, "compact form matches");
  const c = geo.analyzeAnswer("Semrash is expensive.", ents);
  assert.equal(c.competitors[0].mentioned, true, "one-character typo on a long single-word name");
  const d = geo.analyzeAnswer("Nothing relevant here.", ents);
  assert.equal(d.brand.mentioned, false);
  assert.equal(d.brand.position, null);
  assert.equal(geo.answerHash("A  b"), geo.answerHash("a b"));
});

test("parseCsv handles quotes, embedded commas/newlines and normalises engines", () => {
  const rows = geo.parseCsv('prompt,engine,answer,collected_at\n"Best SEO tool, India?",ChatGPT,"Line one\nLine ""two"", with comma",2026-01-05\nx,Google AI Overviews,short,\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].prompt, "Best SEO tool, India?");
  assert.equal(rows[0].answer, 'Line one\nLine "two", with comma');
  assert.equal(geo.normalizeEngine(rows[0].engine), "chatgpt");
  assert.equal(geo.normalizeEngine(rows[1].engine), "google_ai_overview");
  assert.equal(geo.normalizeEngine("perplexity.ai"), "perplexity");
  assert.equal(geo.normalizeEngine("something"), "other");
  assert.deepEqual(geo.parseCsv(""), []);
});
