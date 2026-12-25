// Structured data (JSON-LD) parsing + field-level validation. Deterministic, no network, no LLM.
// Only checks the fields search engines and answer engines actually rely on; it is not a full schema.org validator.

const str = (v) => (typeof v === "string" ? v.trim() : "");
const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const types = (it) => arr(it?.["@type"]).map(String);
const has = (it, t) => types(it).some((x) => x.toLowerCase() === t.toLowerCase());
const text = (v) => (typeof v === "string" ? v : typeof v === "object" && v ? str(v.text || v.name) : "");

/** Flatten every JSON-LD block (including @graph) on a page into a list of typed items. */
export function parseJsonLd($) {
  const items = [];
  let invalid = 0;
  $('script[type="application/ld+json"]').each((_, s) => {
    let data;
    try { data = JSON.parse($(s).text() || ""); } catch { invalid++; return; }
    const stack = Array.isArray(data) ? [...data] : [data];
    while (stack.length) {
      const it = stack.shift();
      if (!it || typeof it !== "object") continue;
      if (Array.isArray(it["@graph"])) stack.push(...it["@graph"]);
      if (it["@type"]) items.push(it);
    }
  });
  return { items: items.slice(0, 50), invalid };
}

const ENTITY = ["Organization", "LocalBusiness", "Person", "ProfessionalService", "Corporation", "MedicalBusiness", "Store", "Restaurant"];
const ARTICLE = ["Article", "BlogPosting", "NewsArticle", "TechArticle", "ScholarlyArticle"];

/**
 * Validate the items that matter for rich results / answer engines.
 * Returns { types, errors: [{type, field, message}], faq: {count, questions}, howto_steps, entity: {type, same_as}, article: {author, date_published, date_modified} }
 */
export function validateSchema(items, { invalid = 0 } = {}) {
  const out = {
    types: [...new Set(items.flatMap(types))].slice(0, 30),
    errors: [], faq: { count: 0, questions: [] }, howto_steps: 0, entity: null, article: null, speakable: false,
  };
  const err = (type, field, message) => { if (out.errors.length < 20) out.errors.push({ type, field, message }); };
  if (invalid) err("JSON-LD", "syntax", `${invalid} script block(s) are not valid JSON`);

  for (const it of items) {
    if (has(it, "FAQPage")) {
      const qs = arr(it.mainEntity);
      if (!qs.length) err("FAQPage", "mainEntity", "FAQPage has no questions (mainEntity is empty)");
      for (const q of qs) {
        if (!q || typeof q !== "object") { err("FAQPage", "mainEntity", "question is not an object"); continue; }
        const qt = str(q.name);
        const at = arr(q.acceptedAnswer).map((a) => text(a)).find(Boolean) || "";
        if (!has(q, "Question")) err("FAQPage", "mainEntity[].@type", "each item must be a Question");
        if (!qt) err("FAQPage", "mainEntity[].name", "question text (name) is missing");
        if (!at) err("FAQPage", "acceptedAnswer.text", `answer text is missing${qt ? ` for "${qt.slice(0, 60)}"` : ""}`);
        if (qt && at) { out.faq.count++; if (out.faq.questions.length < 40) out.faq.questions.push(qt.slice(0, 200)); }
      }
    }
    if (has(it, "HowTo")) {
      const steps = arr(it.step);
      out.howto_steps += steps.length;
      if (!steps.length) err("HowTo", "step", "HowTo has no steps");
      if (!str(it.name)) err("HowTo", "name", "HowTo name is missing");
    }
    if (ARTICLE.some((t) => has(it, t))) {
      const author = arr(it.author).map((a) => text(a)).find(Boolean) || "";
      const a = { author, date_published: str(it.datePublished), date_modified: str(it.dateModified), headline: str(it.headline) };
      if (!a.headline) err(types(it)[0], "headline", "headline is missing");
      if (!author) err(types(it)[0], "author", "author (Person/Organization with a name) is missing");
      if (!a.date_published) err(types(it)[0], "datePublished", "datePublished is missing");
      if (a.date_published && Number.isNaN(Date.parse(a.date_published))) err(types(it)[0], "datePublished", "datePublished is not an ISO date");
      if (a.date_modified && Number.isNaN(Date.parse(a.date_modified))) err(types(it)[0], "dateModified", "dateModified is not an ISO date");
      out.article = out.article || a;
    }
    const ent = ENTITY.find((t) => has(it, t));
    if (ent && !out.entity) {
      const sameAs = arr(it.sameAs).map(str).filter(Boolean);
      out.entity = { type: ent, name: str(it.name), same_as: sameAs.length, has_logo: Boolean(it.logo || it.image), has_description: Boolean(str(it.description)), has_url: Boolean(str(it.url)) };
      if (!out.entity.name) err(ent, "name", `${ent} has no name`);
      if (ent === "LocalBusiness" && !it.address) err(ent, "address", "LocalBusiness has no address");
    }
    if (has(it, "Product")) {
      if (!str(it.name)) err("Product", "name", "Product name is missing");
      if (!it.offers && !it.aggregateRating) err("Product", "offers", "Product has neither offers nor aggregateRating");
    }
    if (has(it, "BreadcrumbList") && !arr(it.itemListElement).length) err("BreadcrumbList", "itemListElement", "breadcrumb list is empty");
    if (it.speakable) out.speakable = true;
  }
  return out;
}

/** Build a FAQPage JSON-LD block from visible question/answer pairs (deterministic, no LLM). */
export function buildFaqJsonLd(pairs) {
  const mainEntity = pairs.filter((p) => p.question && p.answer).slice(0, 20).map((p) => ({
    "@type": "Question", name: p.question.trim().slice(0, 300),
    acceptedAnswer: { "@type": "Answer", text: p.answer.trim().slice(0, 1500) },
  }));
  if (!mainEntity.length) return null;
  return { "@context": "https://schema.org", "@type": "FAQPage", mainEntity };
}
