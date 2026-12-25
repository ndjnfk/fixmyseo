// Public pages (privacy, terms) par dikhne wali details. Build ke waqt NEXT_PUBLIC_SUPPORT_EMAIL do.
export const APP_NAME = "FixMySEO";
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "";
export const LEGAL_UPDATED = "October 3, 2026";
