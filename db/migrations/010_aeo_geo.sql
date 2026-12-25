-- v2: AEO (answer engine optimisation) per-page signals + GEO (AI search visibility) tracking tables

-- per-page AEO signals (question headings, answer lengths, schema report, author/date) + score
ALTER TABLE pages ADD COLUMN aeo_score TINYINT UNSIGNED NULL;
ALTER TABLE pages ADD COLUMN aeo_json JSON NULL;

-- GEO: fixed prompt set per site ("Best X in India?") whose AI answers are tracked over time
CREATE TABLE IF NOT EXISTS geo_prompts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  org_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  prompt VARCHAR(500) NOT NULL,
  prompt_hash CHAR(32) NOT NULL,
  category VARCHAR(40) NOT NULL DEFAULT 'general',
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_geo_prompt (site_id, prompt_hash),
  KEY idx_geo_prompt_org (org_id, id),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
);

-- GEO: competitors whose mentions are counted next to the brand (share of voice)
CREATE TABLE IF NOT EXISTS geo_competitors (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  org_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(120) NOT NULL,
  aliases_json JSON NULL,
  domains_json JSON NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_geo_comp (site_id, name),
  KEY idx_geo_comp_org (org_id, id),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
);

-- GEO: one collected AI answer (pasted / CSV import / permitted API) + the deterministic analysis of it
CREATE TABLE IF NOT EXISTS geo_answers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  org_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  prompt_id BIGINT UNSIGNED NOT NULL,
  engine VARCHAR(30) NOT NULL,
  source ENUM('manual','csv','api') NOT NULL DEFAULT 'manual',
  answer_text MEDIUMTEXT NOT NULL,
  answer_hash CHAR(32) NOT NULL,
  brand_mentioned TINYINT(1) NOT NULL DEFAULT 0,
  brand_cited TINYINT(1) NOT NULL DEFAULT 0,
  brand_position TINYINT UNSIGNED NULL,
  brand_rank TINYINT UNSIGNED NULL,
  analysis_json JSON NULL,
  collected_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_geo_answer (prompt_id, engine, answer_hash),
  KEY idx_geo_ans_site (site_id, collected_at),
  KEY idx_geo_ans_org (org_id, id),
  FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
  FOREIGN KEY (prompt_id) REFERENCES geo_prompts(id) ON DELETE CASCADE
);

-- GEO: entities found in an answer (brand, competitors, other cited domains) for share-of-voice queries
CREATE TABLE IF NOT EXISTS geo_mentions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  org_id BIGINT UNSIGNED NOT NULL,
  site_id BIGINT UNSIGNED NOT NULL,
  answer_id BIGINT UNSIGNED NOT NULL,
  entity_type ENUM('brand','competitor','domain') NOT NULL,
  name VARCHAR(255) NOT NULL,
  mentions INT UNSIGNED NOT NULL DEFAULT 0,
  position TINYINT UNSIGNED NULL,
  cited TINYINT(1) NOT NULL DEFAULT 0,
  cited_urls_json JSON NULL,
  KEY idx_geo_m_answer (answer_id),
  KEY idx_geo_m_site (site_id, entity_type, name),
  FOREIGN KEY (answer_id) REFERENCES geo_answers(id) ON DELETE CASCADE
);

-- plan limits: AEO is included everywhere; GEO prompts (count) and answers (per month) are plan-gated
UPDATE plans SET limits_json = JSON_SET(limits_json, '$.aeo', true, '$.geo_prompts', 5, '$.geo_answers', 50) WHERE code = 'free';
UPDATE plans SET limits_json = JSON_SET(limits_json, '$.aeo', true, '$.geo_prompts', 25, '$.geo_answers', 500) WHERE code = 'starter';
UPDATE plans SET limits_json = JSON_SET(limits_json, '$.aeo', true, '$.geo_prompts', 100, '$.geo_answers', 2000) WHERE code = 'pro';
