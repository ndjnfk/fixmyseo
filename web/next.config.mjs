// Sub-path deploy (e.g. example.com/fixmyseo). basePath is resolved here, so a build never depends on
// shell exports from the deploy tool: NEXT_PUBLIC_BASE_PATH > APP_URL path (env or project .env) > "".
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

function readDotenv(file) {
  const out = {};
  try {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {}
  return out;
}

const fileEnv = { ...readDotenv(path.join(here, "..", ".env")), ...readDotenv(path.join(here, ".env.production")) };
const pick = (k) => process.env[k] || fileEnv[k] || "";

const appUrl = (pick("APP_URL") || pick("NEXT_PUBLIC_SITE_URL")).replace(/\/$/, "");
let fromUrl = "";
try { fromUrl = appUrl ? new URL(appUrl).pathname.replace(/\/$/, "") : ""; } catch {}

const basePath = (pick("NEXT_PUBLIC_BASE_PATH") || fromUrl).replace(/\/$/, "");
const siteUrl = (pick("NEXT_PUBLIC_SITE_URL") || appUrl).replace(/\/$/, "");
const apiUrl = pick("NEXT_PUBLIC_API_URL") || (appUrl ? `${appUrl}/api` : "");

export default {
  basePath,
  // Inlined at build time, so the client bundle always matches the server.
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
    NEXT_PUBLIC_SITE_URL: siteUrl,
    ...(apiUrl && { NEXT_PUBLIC_API_URL: apiUrl }),
  },
};
