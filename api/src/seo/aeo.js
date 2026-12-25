// AEO (Answer Engine Optimisation): does a page answer questions directly, in a form answer engines can lift?
// Signals are extracted while the DOM is intact (analyze.js), the score and issues are pure functions over rows. No LLM.
import { pathOf, isPrivatePath } from "../lib/url.js";

// English + Hinglish + Devanagari question openers
const Q_EN = /^(who|whom|whose|what|what's|when|where|why|how|which|can|could|should|is|are|do|does|did|will|would)\b/i;
// Hinglish / Devanagari question words can sit anywhere in the sentence ("kundli kaise milaye"); \b does not work for Devanagari
const Q_HI = /(?<!\p{L})(kya|kaise|kyun|kyu|kyon|kab|kahan|kaun|kitna|kitne|kitni|क्या|कैसे|क्यों|कब|कहाँ|कहां|कौन|कितना|कितने|कितनी)(?!\p{L})/iu;
const TLDR = /^(tl;?dr|key takeaways?|summary|quick answer|short answer|in short|at a glance|the short version|one[- ]line answer)\b/i;
const DEFINES = /\b(is|are|means|refers to|stands for|was|were)\b|\b(है|हैं|होता है|होती है|कहते हैं)/;
const EVIDENCE = /\b(according to|study|studies|survey|research(?:ers)?|report(?:ed)?|data shows?|statistics|census|source:|cited|published in)\b/gi;
const STAT = /\b\d+(?:[.,]\d+)?\s?(?:%|\b(?:percent|per cent|lakh|crore|million|billion)\b)/gi;
const ARTICLE_PATH = /\/(blog|blogs|article|articles|news|guide|guides|post|posts|tips|how-to|howto|kaise|faq|faqs|learn|resources|knowledge|wiki)(\/|$|-)/i;
const SKIP_PARENTS = new Set(["ul", "ol", "table", "dl", "details", "header", "nav", "footer", "aside", "script", "style", "noscript", "template", "svg", "form", "button"]);
const BLOCK = "h1,h2,h3,h4,p,ul,ol,table,dl,details,blockquote,pre";

const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();
const words = (s) => (s ? clean(s).split(" ").filter(Boolean).length : 0);
// Without a "?" an English heading counts as a question only in real question form ("What is X", "How to Y", "Can I Z").
// Section titles such as "How we protect you" or "How Realthyra OS works" are statements, not questions.
const Q_EN_STRICT = /^(?:(?:what|when|where|why|how|who|whom|whose|which)\s+(?:is|are|was|were|do|does|did|can|could|should|will|would|has|have|to|many|much|long|often|far|old)\b|(?:can|could|should|is|are|do|does|did|will|would)\s+\w)/i;
export const isQuestion = (t) => { const s = clean(t); return s.length >= 8 && s.length <= 220 && (/\?$/.test(s) || Q_EN_STRICT.test(s) || Q_HI.test(s)); };

/** Walk the body once and return the sequence of content blocks (headings, paragraphs, lists, tables) in page order. */
function blocks($) {
  const out = [];
  $("body").find(BLOCK).each((_, el) => {
    let p = el.parent;
    while (p && p.type === "tag") { if (SKIP_PARENTS.has(p.name)) return; p = p.parent; }
    const tag = el.name;
    const t = clean($(el).text());
    if (!t) return;
    out.push({ tag, text: t, words: words(t) });
  });
  return out.slice(0, 2000);
}

function answerFor(seq, i) {
  const next = seq[i + 1];
  if (!next || /^h[1-4]$/.test(next.tag)) return { type: "none", words: 0, answer: "" };
  const type = next.tag === "p" || next.tag === "blockquote" ? "paragraph" : next.tag === "table" ? "table" : next.tag === "pre" ? "code" : "list";
  return { type, words: next.words, answer: next.text.slice(0, 300) };
}

const direct = (a) => (a.type === "paragraph" ? a.words >= 8 && a.words <= 90 : a.type !== "none" && a.words >= 8);

function authorOf($, schema) {
  const meta = clean($('meta[name="author" i]').attr("content"));
  const rel = clean($('a[rel~="author"], [itemprop="author"]').first().text());
  const cls = clean($('[class*="author"], [class*="byline"], [class*="writer"]').first().text());
  const s = schema?.article?.author || "";
  return (s || meta || rel || cls).slice(0, 100);
}

function dateOf($, schema, kind) {
  const metas = kind === "modified"
    ? ['meta[property="article:modified_time" i]', 'meta[name="last-modified" i]', 'meta[itemprop="dateModified" i]']
    : ['meta[property="article:published_time" i]', 'meta[name="date" i]', 'meta[itemprop="datePublished" i]', 'meta[name="pubdate" i]'];
  for (const sel of metas) { const v = clean($(sel).attr("content")); if (v && !Number.isNaN(Date.parse(v))) return v; }
  const s = kind === "modified" ? schema?.article?.date_modified : schema?.article?.date_published;
  if (s && !Number.isNaN(Date.parse(s))) return s;
  if (kind === "published") { const t = clean($("time[datetime]").first().attr("datetime")); if (t && !Number.isNaN(Date.parse(t))) return t; }
  return "";
}

/** Signals computed from the live DOM. `schema` is validateSchema() output. `externalLinks` from the link pass. */
export function aeoSignals($, { schema = null, externalLinks = 0, text = "" } = {}) {
  const seq = blocks($);
  const questions = [];
  const h2 = seq.filter((b) => b.tag === "h2").length;
  let jumps = 0, sawH2 = false, sawH3 = false;
  seq.forEach((b, i) => {
    if (b.tag === "h2") { sawH2 = true; sawH3 = false; }
    if (b.tag === "h3") { if (!sawH2) jumps++; sawH3 = true; }
    if (b.tag === "h4" && !sawH3) jumps++;
    if (/^h[1-4]$/.test(b.tag) && isQuestion(b.text) && questions.length < 40) {
      const a = answerFor(seq, i);
      questions.push({ q: b.text.slice(0, 220), source: b.tag, type: a.type, words: a.words, direct: direct(a), answer: a.answer });
    }
  });
  // visible FAQ widgets: <details><summary>Q</summary>A</details> and <dl><dt>Q</dt><dd>A</dd>
  $("details").each((_, d) => {
    if (questions.length >= 40) return;
    const q = clean($(d).children("summary").first().text());
    if (!isQuestion(q)) return;
    const body = clean($(d).clone().children("summary").remove().end().text());
    questions.push({ q: q.slice(0, 220), source: "faq", type: "paragraph", words: words(body), direct: words(body) >= 8 && words(body) <= 120, answer: body.slice(0, 300) });
  });
  $("dl dt").each((_, dt) => {
    if (questions.length >= 40) return;
    const q = clean($(dt).text());
    if (!isQuestion(q)) return;
    const body = clean($(dt).next("dd").text());
    questions.push({ q: q.slice(0, 220), source: "faq", type: "paragraph", words: words(body), direct: words(body) >= 8 && words(body) <= 120, answer: body.slice(0, 300) });
  });
  const faqWidgets = $("details").length + $("dl").length + $('[class*="faq"],[class*="FAQ"],[id*="faq"],[id*="FAQ"]').length;

  const paras = seq.filter((b) => b.tag === "p");
  const first = paras[0];
  const h1 = clean($("h1").first().text()).toLowerCase();
  const topicTokens = h1.split(/[^a-z0-9ऀ-ॿ]+/).filter((w) => w.length > 3).slice(0, 6);
  const introDefines = Boolean(first && topicTokens.some((w) => first.text.toLowerCase().includes(w)) && DEFINES.test(first.text));
  const tldr = seq.some((b) => TLDR.test(b.text)) || $('[class*="tldr"],[class*="takeaway"],[class*="key-points"],[class*="summary-box"]').length > 0 ||
    $("strong,b").filter((_, e) => TLDR.test(clean($(e).text()))).length > 0;
  const body = text || clean($("body").text());

  return {
    questions,
    question_count: questions.length,
    direct_count: questions.filter((q) => q.direct).length,
    faq_widgets: faqWidgets,
    h2_count: h2, heading_jumps: jumps,
    lists: seq.filter((b) => b.tag === "ul" || b.tag === "ol").length,
    tables: seq.filter((b) => b.tag === "table").length,
    paragraphs: paras.length,
    long_paragraphs: paras.filter((b) => b.words > 120).length,
    avg_paragraph_words: paras.length ? Math.round(paras.reduce((a, b) => a + b.words, 0) / paras.length) : 0,
    first_paragraph_words: first?.words || 0,
    intro_defines: introDefines,
    tldr,
    author: authorOf($, schema),
    date_published: dateOf($, schema, "published"),
    date_modified: dateOf($, schema, "modified"),
    stats: (body.match(STAT) || []).length,
    evidence_words: (body.match(EVIDENCE) || []).length,
    external_links: externalLinks,
    schema: schema ? { types: schema.types, errors: schema.errors, faq_count: schema.faq.count, faq_questions: schema.faq.questions, howto_steps: schema.howto_steps, entity: schema.entity, article: schema.article, speakable: schema.speakable } : null,
  };
}

const monthsAgo = (iso) => (iso && !Number.isNaN(Date.parse(iso)) ? (Date.now() - Date.parse(iso)) / (30.4 * 86400e3) : null);

/** Pages that should carry author/date/questions: articles, guides, FAQs, or long pages built around questions. */
export function isArticleLike(row) {
  const a = row.aeo || {};
  if (!row.url || isPrivatePath(row.url) || pathOf(row.url) === "/") return false;
  if (a.schema?.article) return true;
  if (ARTICLE_PATH.test(pathOf(row.url))) return true;
  return (row.word_count || 0) >= 800 && (a.question_count || 0) >= 1;
}

/** Answer-readiness checklist for one page. Checks that do not apply (e.g. author on a product page) are excluded from the total. */
export function aeoScore(row) {
  const a = row.aeo || {};
  const article = isArticleLike(row);
  const checks = [];
  const add = (key, ok, weight, label, fix, applies = true) => { if (applies) checks.push({ key, ok: Boolean(ok), weight, label, fix }); };
  const qn = a.question_count || 0;
  const schemaOk = a.schema && a.schema.types?.length && !a.schema.errors?.length;

  add("questions_present", qn >= 1, 10, "Has question headings or an FAQ", "Add H2/H3 headings phrased as the questions people ask (e.g. \"How does X work?\").");
  add("direct_answers", qn >= 1 && a.direct_count / qn >= 0.7, 20, "Every question is answered directly underneath", "Put a 8-90 word direct answer (or a list/table) right after each question heading.");
  add("answer_first_intro", a.first_paragraph_words >= 20 && a.first_paragraph_words <= 80, 10, "Opening paragraph is 20-80 words", "Start with a short paragraph that states what the page is about and the key answer.");
  add("tldr_or_definition", a.tldr || a.intro_defines, 5, "Summary / definition up front", "Add a one-line definition (\"X is ...\") or a Key takeaways box at the top.");
  add("lists_or_tables", (a.lists || 0) + (a.tables || 0) >= 1, 6, "Uses lists or tables", "Turn steps, comparisons and options into bulleted lists or tables.");
  add("short_paragraphs", (a.long_paragraphs || 0) === 0, 6, "No paragraph over 120 words", `Split ${a.long_paragraphs || 0} long paragraph(s) into shorter ones.`);
  add("heading_structure", (a.h2_count || 0) >= 2 && (a.heading_jumps || 0) === 0, 6, "Clear H2/H3 structure", "Use at least two H2 sections and never jump from H1 to H3.");
  add("evidence", (a.stats || 0) + (a.evidence_words || 0) + (a.external_links || 0) >= 1, 5, "Cites facts, numbers or sources", "Add specific numbers, dates or a link to the source you rely on.");
  add("depth", (row.word_count || 0) >= 300, 5, "At least 300 words", "Thin pages are rarely used as an answer source.");
  add("schema_valid", schemaOk, 8, "Structured data present and valid", a.schema?.errors?.length ? `Fix: ${a.schema.errors[0].type}.${a.schema.errors[0].field}` : "Add JSON-LD (Article / FAQPage / Service / Organization).");
  add("faq_schema", a.schema?.faq_count >= 1 && !a.schema.errors.some((e) => e.type === "FAQPage"), 6, "Visible FAQ also has FAQPage schema", "Add FAQPage JSON-LD that repeats the visible questions and answers.", qn >= 2);
  add("author", Boolean(a.author), 8, "Named author", "Show who wrote the page (byline + Person schema).", article);
  add("dates", Boolean(a.date_modified || a.date_published), 6, "Published / updated date", "Show a visible date and add datePublished / dateModified.", article);
  const age = monthsAgo(a.date_modified || a.date_published);
  add("fresh", age != null && age <= 18, 4, "Updated in the last 18 months", "Review the content and update the date when you change it.", article && age != null);

  const total = checks.reduce((s, c) => s + c.weight, 0) || 1;
  const got = checks.reduce((s, c) => s + (c.ok ? c.weight : 0), 0);
  return {
    url: row.url, score: Math.round((100 * got) / total), article_like: article, checks,
    todo: checks.filter((c) => !c.ok).sort((x, y) => y.weight - x.weight).map((c) => ({ key: c.key, label: c.label, fix: c.fix, weight: c.weight })),
  };
}

const normFull = (s) => clean(s).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "");
const norm = (s) => normFull(s).slice(0, 40);

/** Deterministic AEO issues over crawled rows (rows must carry `aeo`). Types are prefixed aeo_. */
export function aeoIssues(rows) {
  const out = [];
  const add = (type, severity, url, detail) => out.push({ type, severity, url, detail: String(detail || "").slice(0, 500) });
  for (const r of rows) {
    if (r.status !== 200 || !r.aeo || isPrivatePath(r.url)) continue;
    const a = r.aeo;
    const article = isArticleLike(r);
    const noAns = a.questions.filter((q) => !q.direct && (q.type === "none" || q.words < 8));
    if (noAns.length) add("aeo_question_no_answer", "med", r.url, `${noAns.length} question(s) without a direct answer, e.g. "${noAns[0].q}"`);
    const long = a.questions.filter((q) => q.type === "paragraph" && q.words > 90);
    if (long.length) add("aeo_long_answer", "low", r.url, `${long.length} answer(s) over 90 words, e.g. "${long[0].q}" (${long[0].words} words)`);
    const faqSchema = a.schema?.types?.includes("FAQPage");
    if (a.question_count >= 3 && !faqSchema) add("aeo_faq_without_schema", "low", r.url, `${a.question_count} visible questions but no FAQPage JSON-LD`);
    if (faqSchema && a.schema.faq_questions?.length) {
      const body = normFull(r.text || ""); // full page text, not truncated like a single question
      const missing = a.schema.faq_questions.filter((q) => !body.includes(norm(q)));
      if (missing.length / a.schema.faq_questions.length > 0.5) add("aeo_faq_schema_mismatch", "med", r.url, `${missing.length}/${a.schema.faq_questions.length} FAQ schema questions are not visible on the page, e.g. "${missing[0]}"`);
    }
    if (a.schema?.errors?.length) add("aeo_schema_invalid", "med", r.url, a.schema.errors.slice(0, 3).map((e) => `${e.type}.${e.field}: ${e.message}`).join("; "));
    if (a.long_paragraphs >= 3) add("aeo_long_paragraphs", "low", r.url, `${a.long_paragraphs} paragraphs over 120 words (avg ${a.avg_paragraph_words})`);
    if (a.first_paragraph_words > 100) add("aeo_intro_too_long", "low", r.url, `first paragraph has ${a.first_paragraph_words} words; answer engines prefer a short direct opening`);
    if (a.heading_jumps > 0) add("aeo_heading_jumps", "low", r.url, `${a.heading_jumps} heading level jump(s) (H1 -> H3 or H2 -> H4)`);
    if (article) {
      if (!a.author) add("aeo_no_author", "low", r.url, "no visible author or author schema");
      if (!a.date_modified && !a.date_published) add("aeo_no_date", "low", r.url, "no published/updated date (meta, <time> or schema)");
      const age = monthsAgo(a.date_modified || a.date_published);
      if (age != null && age > 18) add("aeo_stale_content", "low", r.url, `last updated ${Math.round(age)} months ago`);
      if (a.question_count === 0 && (r.word_count || 0) >= 600) add("aeo_no_questions", "low", r.url, `${r.word_count} words but no question headings or FAQ`);
    }
  }
  return out;
}

/** Site-level AEO summary for the report snapshot. */
export function aeoSummary(rows) {
  const ok = rows.filter((r) => r.status === 200 && r.aeo && !isPrivatePath(r.url));
  if (!ok.length) return { score: null, pages: 0 };
  const scores = ok.map((r) => r.aeo_score ?? aeoScore(r).score);
  return {
    score: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length),
    pages: ok.length,
    with_questions: ok.filter((r) => r.aeo.question_count > 0).length,
    questions: ok.reduce((a, r) => a + r.aeo.question_count, 0),
    direct_answers: ok.reduce((a, r) => a + r.aeo.direct_count, 0),
    with_faq_schema: ok.filter((r) => r.aeo.schema?.faq_count > 0).length,
    with_author: ok.filter((r) => r.aeo.author).length,
    with_dates: ok.filter((r) => r.aeo.date_modified || r.aeo.date_published).length,
    schema_errors: ok.filter((r) => r.aeo.schema?.errors?.length).length,
  };
}

/** Match a question (e.g. a Search Console query) to the pages that already answer it. Returns best page + coverage. */
export function matchQuestion(question, rows) {
  const qTokens = new Set(clean(question).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));
  if (!qTokens.size) return { covered: "none", page: null, overlap: 0 };
  let best = { covered: "none", page: null, overlap: 0 };
  for (const r of rows) {
    if (r.status !== 200 || !r.aeo) continue;
    for (const q of r.aeo.questions) {
      const t = new Set(q.q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));
      const hit = [...qTokens].filter((w) => t.has(w)).length / qTokens.size;
      if (hit > best.overlap) best = { covered: hit >= 0.6 ? (q.direct ? "answered" : "partial") : "none", page: r.url, overlap: +hit.toFixed(2), heading: q.q };
    }
  }
  return best;
}
