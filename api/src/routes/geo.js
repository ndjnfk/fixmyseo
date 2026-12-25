// GEO (AI search visibility): prompt set, competitors, collected AI answers (manual paste / CSV import) and their metrics.
// Answers are never scraped from AI products; they are supplied by the user (or later by a permitted API). Analysis is deterministic.
import { z } from "zod";
import { db, json, one, tx } from "../db.js";
import { audit } from "../lib/audit.js";
import { getConfig, saveConfig, splitList } from "../lib/automation.js";
import { planFor, release, reserve, settle } from "../lib/quota.js";
import { auth, ownSite, requireRole, wrap } from "../middleware/auth.js";
import { AI_BOTS, ENGINES, analyzeAnswer, answerHash, hostKey, normalizeEngine, parseCsv, promptHash } from "../seo/geo.js";

const engineSchema = z.string().min(2).max(40).transform(normalizeEngine);
const dateSchema = z.string().max(40).optional().transform((v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v) : null));

/** Brand (from site config, default = domain label) + competitors (table) in the shape analyzeAnswer() expects. */
export async function entitiesFor(site) {
  const cfg = getConfig(site);
  const name = cfg.geo?.brand?.trim() || site.domain.split(".")[0];
  const aliases = splitList(cfg.geo?.aliases, /[,\n]/);
  const [comps] = await db.query("SELECT id, name, aliases_json, domains_json FROM geo_competitors WHERE site_id=? ORDER BY name LIMIT 50", [site.id]);
  return {
    brand: { name, aliases, domains: [site.domain] },
    competitors: comps.map((c) => ({ id: c.id, name: c.name, aliases: json(c.aliases_json) || [], domains: json(c.domains_json) || [] })),
  };
}

/** Insert one answer + its mentions inside conn. Throws ER_DUP_ENTRY for an identical answer to the same prompt/engine. */
async function storeAnswer(conn, { site, promptId, engine, source, text, collectedAt, userId, entities }) {
  const a = analyzeAnswer(text, entities);
  const [r] = await conn.query(
    `INSERT INTO geo_answers (org_id, site_id, prompt_id, engine, source, answer_text, answer_hash, brand_mentioned, brand_cited, brand_position, brand_rank, analysis_json, collected_at, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [site.org_id, site.id, promptId, engine, source, text.slice(0, 100_000), answerHash(text), a.brand.mentioned ? 1 : 0, a.brand.cited ? 1 : 0,
      a.brand.position, a.brand.rank, JSON.stringify(a), collectedAt || new Date(), userId]);
  await insertMentions(conn, site, r.insertId, a);
  return { id: r.insertId, analysis: a };
}

async function insertMentions(conn, site, answerId, a) {
  const rows = [];
  const push = (type, e) => rows.push([site.org_id, site.id, answerId, type, e.name.slice(0, 255), e.mentions, e.position, e.cited ? 1 : 0, JSON.stringify(e.cited_urls || [])]);
  if (a.brand.mentioned) push("brand", a.brand);
  for (const c of a.competitors) if (c.mentioned) push("competitor", c);
  const known = new Set([...(a.brand.cited_urls || []).map(hostKey)]);
  for (const d of a.cited_domains.slice(0, 30)) if (!known.has(d)) rows.push([site.org_id, site.id, answerId, "domain", d, 1, null, 1, "[]"]);
  if (rows.length) await conn.query("INSERT INTO geo_mentions (org_id, site_id, answer_id, entity_type, name, mentions, position, cited, cited_urls_json) VALUES ?", [rows]);
}

async function promptCapacity(site, wanted) {
  const plan = await planFor(site.org_id);
  const limit = plan.limits.geo_prompts ?? null;
  const [[{ n }]] = await db.query("SELECT COUNT(*) n FROM geo_prompts WHERE site_id=?", [site.id]);
  return { ok: limit == null || n + wanted <= limit, count: n, limit, plan: plan.code };
}

export function geoRoutes(app) {
  // ---- overview ----
  app.get("/sites/:id/geo", auth, wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const entities = await entitiesFor(site);
    const plan = await planFor(site.org_id);
    const rep = await one("SELECT report_json FROM reports WHERE site_id=? AND kind='audit' ORDER BY id DESC LIMIT 1", [site.id]);
    const report = rep ? json(rep.report_json) : null;
    const [prompts] = await db.query(
      `SELECT p.id, p.prompt, p.category, p.active, p.created_at, COUNT(a.id) answers, COALESCE(SUM(a.brand_mentioned),0) mentioned, COALESCE(SUM(a.brand_cited),0) cited, MAX(a.collected_at) last_at
       FROM geo_prompts p LEFT JOIN geo_answers a ON a.prompt_id=p.id WHERE p.site_id=? GROUP BY p.id ORDER BY p.active DESC, p.id`, [site.id]);
    const [byEngine] = await db.query(
      `SELECT engine, COUNT(*) answers, SUM(brand_mentioned) mentioned, SUM(brand_cited) cited, ROUND(AVG(brand_position)) avg_position, ROUND(AVG(brand_rank),1) avg_rank
       FROM geo_answers WHERE site_id=? AND collected_at >= DATE_SUB(NOW(), INTERVAL 90 DAY) GROUP BY engine ORDER BY answers DESC`, [site.id]);
    const [trend] = await db.query(
      `SELECT YEARWEEK(collected_at, 3) wk, MIN(DATE(collected_at)) week_start, COUNT(*) answers, SUM(brand_mentioned) mentioned, SUM(brand_cited) cited
       FROM geo_answers WHERE site_id=? AND collected_at >= DATE_SUB(NOW(), INTERVAL 84 DAY) GROUP BY wk ORDER BY wk`, [site.id]);
    const [voice] = await db.query(
      `SELECT m.entity_type, m.name, COUNT(DISTINCT m.answer_id) answers, SUM(m.mentions) mentions, SUM(m.cited) cited
       FROM geo_mentions m JOIN geo_answers a ON a.id=m.answer_id
       WHERE m.site_id=? AND a.collected_at >= DATE_SUB(NOW(), INTERVAL 90 DAY) GROUP BY m.entity_type, m.name ORDER BY answers DESC, mentions DESC LIMIT 40`, [site.id]);
    const [[tot]] = await db.query("SELECT COUNT(*) answers, SUM(brand_mentioned) mentioned, SUM(brand_cited) cited FROM geo_answers WHERE site_id=? AND collected_at >= DATE_SUB(NOW(), INTERVAL 90 DAY)", [site.id]);
    const [recent] = await db.query(
      `SELECT a.id, p.prompt, a.engine, a.source, a.brand_mentioned, a.brand_cited, a.brand_position, a.brand_rank, a.collected_at, LEFT(a.answer_text, 240) excerpt
       FROM geo_answers a JOIN geo_prompts p ON p.id=a.prompt_id WHERE a.site_id=? ORDER BY a.collected_at DESC, a.id DESC LIMIT 20`, [site.id]);
    const [[usage]] = await db.query("SELECT used, reserved FROM usage_monthly WHERE org_id=? AND period=DATE_FORMAT(NOW(),'%Y-%m') AND metric='geo_answers'", [site.org_id]);
    res.json({
      brand: entities.brand, competitors: entities.competitors, engines: ENGINES, bots: AI_BOTS.map((b) => b.ua),
      readiness: report?.geo || null, aeo_score: report?.aeo?.score ?? null,
      prompts, limits: { geo_prompts: plan.limits.geo_prompts ?? null, geo_answers: plan.limits.geo_answers ?? null, used: usage?.used || 0, plan: plan.code },
      metrics: {
        total: { answers: Number(tot.answers), mentioned: Number(tot.mentioned || 0), cited: Number(tot.cited || 0) },
        by_engine: byEngine.map((r) => ({ ...r, answers: Number(r.answers), mentioned: Number(r.mentioned), cited: Number(r.cited), avg_position: r.avg_position == null ? null : Number(r.avg_position), avg_rank: r.avg_rank == null ? null : Number(r.avg_rank) })),
        trend: trend.map((r) => ({ week_start: r.week_start, answers: Number(r.answers), mentioned: Number(r.mentioned), cited: Number(r.cited) })),
        share_of_voice: voice.filter((v) => v.entity_type !== "domain").map((v) => ({ ...v, answers: Number(v.answers), mentions: Number(v.mentions), cited: Number(v.cited) })),
        cited_domains: voice.filter((v) => v.entity_type === "domain").slice(0, 15).map((v) => ({ name: v.name, answers: Number(v.answers) })),
      },
      recent,
    });
  }));

  // ---- brand + competitors ----
  app.put("/sites/:id/geo/brand", auth, requireRole("editor"), wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const b = z.object({ brand: z.string().trim().max(120).default(""), aliases: z.string().max(1000).default("") }).parse(req.body);
    const cfg = getConfig(site);
    cfg.geo = { brand: b.brand, aliases: splitList(b.aliases, /[,\n]/).join(", ") };
    await saveConfig(site, cfg);
    await audit(req, "geo.brand.update", { entity: "site", entityId: site.id, meta: cfg.geo });
    res.json({ ok: true, geo: cfg.geo });
  }));

  app.post("/sites/:id/geo/competitors", auth, requireRole("editor"), wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const b = z.object({ name: z.string().trim().min(2).max(120), aliases: z.string().max(500).default(""), domains: z.string().max(500).default("") }).parse(req.body);
    const [[{ n }]] = await db.query("SELECT COUNT(*) n FROM geo_competitors WHERE site_id=?", [site.id]);
    if (n >= 20) return res.status(400).json({ error: "maximum 20 competitors per site" });
    const domains = splitList(b.domains, /[,\s]/).map(hostKey).filter(Boolean);
    try {
      const [r] = await db.query("INSERT INTO geo_competitors (org_id, site_id, name, aliases_json, domains_json) VALUES (?,?,?,?,?)",
        [site.org_id, site.id, b.name, JSON.stringify(splitList(b.aliases, /[,\n]/)), JSON.stringify(domains)]);
      await audit(req, "geo.competitor.add", { entity: "site", entityId: site.id, meta: { name: b.name } });
      res.status(201).json({ id: r.insertId });
    } catch (e) {
      if (e.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "competitor already exists" });
      throw e;
    }
  }));

  app.delete("/sites/:id/geo/competitors/:cid", auth, requireRole("editor"), wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    await db.query("DELETE FROM geo_competitors WHERE id=? AND site_id=?", [req.params.cid, site.id]);
    res.json({ ok: true });
  }));

  // ---- prompts ----
  app.post("/sites/:id/geo/prompts", auth, requireRole("editor"), wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const b = z.object({ prompts: z.union([z.string().max(20000), z.array(z.string().max(500)).max(100)]), category: z.string().trim().max(40).default("general") }).parse(req.body);
    const list = [...new Set((Array.isArray(b.prompts) ? b.prompts : splitList(b.prompts, /\n/)).map((p) => p.trim()).filter((p) => p.length >= 5 && p.length <= 500))].slice(0, 100);
    if (!list.length) return res.status(400).json({ error: "enter at least one prompt (5-500 characters, one per line)" });
    const cap = await promptCapacity(site, list.length);
    if (!cap.ok) return res.status(402).json({ error: "plan limit reached", metric: "geo_prompts", limit: cap.limit, count: cap.count, plan: cap.plan });
    const [r] = await db.query("INSERT IGNORE INTO geo_prompts (org_id, site_id, prompt, prompt_hash, category, created_by) VALUES ?",
      [list.map((p) => [site.org_id, site.id, p, promptHash(p), b.category || "general", req.user.id])]);
    await audit(req, "geo.prompts.add", { entity: "site", entityId: site.id, meta: { added: r.affectedRows } });
    res.status(201).json({ added: r.affectedRows, skipped: list.length - r.affectedRows });
  }));

  app.patch("/sites/:id/geo/prompts/:pid", auth, requireRole("editor"), wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const b = z.object({ active: z.boolean().optional(), category: z.string().trim().min(1).max(40).optional() }).parse(req.body);
    const sets = [], vals = [];
    if (b.active != null) { sets.push("active=?"); vals.push(b.active ? 1 : 0); }
    if (b.category) { sets.push("category=?"); vals.push(b.category); }
    if (!sets.length) return res.status(400).json({ error: "nothing to update" });
    const [r] = await db.query(`UPDATE geo_prompts SET ${sets.join(",")} WHERE id=? AND site_id=?`, [...vals, req.params.pid, site.id]);
    if (!r.affectedRows) return res.status(404).json({ error: "not found" });
    res.json({ ok: true });
  }));

  app.delete("/sites/:id/geo/prompts/:pid", auth, requireRole("editor"), wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const [r] = await db.query("DELETE FROM geo_prompts WHERE id=? AND site_id=?", [req.params.pid, site.id]);
    if (!r.affectedRows) return res.status(404).json({ error: "not found" });
    await audit(req, "geo.prompt.delete", { entity: "site", entityId: site.id, meta: { prompt_id: Number(req.params.pid) } });
    res.json({ ok: true });
  }));

  // ---- answers ----
  app.post("/sites/:id/geo/answers", auth, requireRole("editor"), wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const b = z.object({ prompt_id: z.coerce.number().int().positive(), engine: engineSchema, answer: z.string().trim().min(20).max(100_000), collected_at: dateSchema }).parse(req.body);
    const prompt = await one("SELECT id FROM geo_prompts WHERE id=? AND site_id=?", [b.prompt_id, site.id]);
    if (!prompt) return res.status(404).json({ error: "prompt not found" });
    const q = await reserve(site.org_id, "geo_answers", 1);
    if (!q.ok) return res.status(402).json({ error: "monthly GEO answer quota exceeded", metric: "geo_answers", limit: q.limit, used: q.used, plan: q.plan });
    const entities = await entitiesFor(site);
    try {
      const out = await tx((conn) => storeAnswer(conn, { site, promptId: prompt.id, engine: b.engine, source: "manual", text: b.answer, collectedAt: b.collected_at, userId: req.user.id, entities }));
      await settle(site.org_id, "geo_answers", 1, 1, q.period);
      await audit(req, "geo.answer.add", { entity: "site", entityId: site.id, meta: { prompt_id: prompt.id, engine: b.engine, mentioned: out.analysis.brand.mentioned } });
      res.status(201).json({ id: out.id, analysis: out.analysis });
    } catch (e) {
      await release(site.org_id, "geo_answers", 1, q.period);
      if (e.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "this exact answer is already recorded for this prompt and engine" });
      throw e;
    }
  }));

  // CSV import: columns prompt, engine, answer[, collected_at][, category]. Unknown prompts are created (within the plan limit).
  app.post("/sites/:id/geo/import", auth, requireRole("editor"), wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const { csv } = z.object({ csv: z.string().min(10).max(5_000_000) }).parse(req.body);
    const rows = parseCsv(csv, { maxRows: 500 });
    if (!rows.length || !("prompt" in rows[0]) || !("answer" in rows[0])) return res.status(400).json({ error: "CSV needs a header row with at least: prompt, engine, answer" });
    const valid = rows.filter((r) => r.prompt.length >= 5 && r.answer.length >= 20);
    if (!valid.length) return res.status(400).json({ error: "no usable rows (prompt >= 5 chars, answer >= 20 chars)" });
    const q = await reserve(site.org_id, "geo_answers", valid.length);
    if (!q.ok) return res.status(402).json({ error: "monthly GEO answer quota exceeded", metric: "geo_answers", limit: q.limit, used: q.used, needed: valid.length, plan: q.plan });
    const entities = await entitiesFor(site);
    const skipped = [];
    let imported = 0, created = 0;
    const cap = await promptCapacity(site, 0);
    let promptCount = cap.count;
    const promptIds = new Map();
    for (const [i, r] of valid.entries()) {
      try {
        await tx(async (conn) => {
          const h = promptHash(r.prompt);
          let pid = promptIds.get(h);
          if (!pid) {
            const ex = await one("SELECT id FROM geo_prompts WHERE site_id=? AND prompt_hash=?", [site.id, h], conn);
            if (ex) pid = ex.id;
            else {
              if (cap.limit != null && promptCount >= cap.limit) throw Object.assign(new Error(`prompt limit (${cap.limit}) reached; prompt not created`), { code: "PROMPT_LIMIT" });
              const [ins] = await conn.query("INSERT INTO geo_prompts (org_id, site_id, prompt, prompt_hash, category, created_by) VALUES (?,?,?,?,?,?)",
                [site.org_id, site.id, r.prompt.slice(0, 500), h, (r.category || "general").slice(0, 40), req.user.id]);
              pid = ins.insertId; promptCount++; created++;
            }
            promptIds.set(h, pid);
          }
          await storeAnswer(conn, { site, promptId: pid, engine: normalizeEngine(r.engine), source: "csv", text: r.answer, collectedAt: r.collected_at && !Number.isNaN(Date.parse(r.collected_at)) ? new Date(r.collected_at) : null, userId: req.user.id, entities });
        });
        imported++;
      } catch (e) {
        skipped.push({ row: i + 2, reason: e.code === "ER_DUP_ENTRY" ? "duplicate answer" : e.code === "PROMPT_LIMIT" ? e.message : "could not store row" });
        if (!["ER_DUP_ENTRY", "PROMPT_LIMIT"].includes(e.code)) throw e;
      }
    }
    await settle(site.org_id, "geo_answers", valid.length, imported, q.period);
    await audit(req, "geo.import", { entity: "site", entityId: site.id, meta: { imported, created_prompts: created, skipped: skipped.length } });
    res.json({ imported, created_prompts: created, skipped });
  }));

  app.get("/sites/:id/geo/answers", auth, wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const q = z.object({ prompt_id: z.coerce.number().int().optional(), engine: z.string().max(40).optional(), limit: z.coerce.number().int().min(1).max(500).default(100) }).parse(req.query);
    const where = ["a.site_id=?"], vals = [site.id];
    if (q.prompt_id) { where.push("a.prompt_id=?"); vals.push(q.prompt_id); }
    if (q.engine) { where.push("a.engine=?"); vals.push(normalizeEngine(q.engine)); }
    const [rows] = await db.query(
      `SELECT a.id, a.prompt_id, p.prompt, a.engine, a.source, a.brand_mentioned, a.brand_cited, a.brand_position, a.brand_rank, a.analysis_json, a.collected_at, LEFT(a.answer_text, 400) excerpt
       FROM geo_answers a JOIN geo_prompts p ON p.id=a.prompt_id WHERE ${where.join(" AND ")} ORDER BY a.collected_at DESC, a.id DESC LIMIT ?`, [...vals, q.limit]);
    res.json(rows.map((r) => ({ ...r, analysis: json(r.analysis_json), analysis_json: undefined })));
  }));

  app.get("/sites/:id/geo/answers/:aid", auth, wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const r = await one("SELECT a.*, p.prompt FROM geo_answers a JOIN geo_prompts p ON p.id=a.prompt_id WHERE a.id=? AND a.site_id=?", [req.params.aid, site.id]);
    if (!r) return res.status(404).json({ error: "not found" });
    res.json({ ...r, analysis: json(r.analysis_json), analysis_json: undefined });
  }));

  app.delete("/sites/:id/geo/answers/:aid", auth, requireRole("editor"), wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const [r] = await db.query("DELETE FROM geo_answers WHERE id=? AND site_id=?", [req.params.aid, site.id]);
    if (!r.affectedRows) return res.status(404).json({ error: "not found" });
    res.json({ ok: true });
  }));

  // Re-run the deterministic analysis over stored answers (after changing brand aliases or competitors). No quota: nothing new is collected.
  app.post("/sites/:id/geo/reanalyze", auth, requireRole("editor"), wrap(async (req, res) => {
    const site = await ownSite(req, res);
    if (!site) return;
    const entities = await entitiesFor(site);
    const [rows] = await db.query("SELECT id, answer_text FROM geo_answers WHERE site_id=? ORDER BY id DESC LIMIT 2000", [site.id]);
    let n = 0;
    for (const r of rows) {
      const a = analyzeAnswer(r.answer_text, entities);
      await tx(async (conn) => {
        await conn.query("UPDATE geo_answers SET brand_mentioned=?, brand_cited=?, brand_position=?, brand_rank=?, analysis_json=? WHERE id=?",
          [a.brand.mentioned ? 1 : 0, a.brand.cited ? 1 : 0, a.brand.position, a.brand.rank, JSON.stringify(a), r.id]);
        await conn.query("DELETE FROM geo_mentions WHERE answer_id=?", [r.id]);
        await insertMentions(conn, site, r.id, a);
      });
      n++;
    }
    await audit(req, "geo.reanalyze", { entity: "site", entityId: site.id, meta: { answers: n } });
    res.json({ reanalyzed: n });
  }));
}
