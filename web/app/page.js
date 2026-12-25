import LoginForm from "./LoginForm";
import { SITE_URL } from "../lib/site";

export const metadata = {
  title: "Find & Fix What Holds Your Site Back on Google | FixMySEO",
  description:
    "Log in or create a free account to audit your website's SEO, track keyword rankings, and fix what holds you back on Google.",
  ...(SITE_URL && { alternates: { canonical: SITE_URL } }),
};

export default function Login() {
  const schema = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: "FixMySEO",
    url: SITE_URL || undefined,
    description:
      "FixMySEO audits your website, researches keywords and brings in your Google Search Console data, then tells you exactly what to fix for better Google rankings.",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Any",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />
      <LoginForm />
    </>
  );
}
