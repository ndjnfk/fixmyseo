import SitesList from "./SitesList";
import { SITE_URL } from "../../lib/site";

export const metadata = {
  title: "Website SEO Dashboard – Manage All Your Sites | FixMySEO",
  description:
    "Manage and monitor SEO health across all your websites. Add a site and run a full technical SEO audit in seconds.",
  ...(SITE_URL && { alternates: { canonical: `${SITE_URL}/sites` } }),
};

export default function Sites() {
  const schema = SITE_URL
    ? {
        "@context": "https://schema.org",
        "@type": "WebPage",
        name: "Website SEO Dashboard",
        url: `${SITE_URL}/sites`,
        description:
          "Monitor SEO health scores, open issues and audit status for all your websites in one place.",
        isPartOf: { "@type": "WebSite", url: SITE_URL, name: "FixMySEO" },
        breadcrumb: {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
            { "@type": "ListItem", position: 2, name: "Your Sites", item: `${SITE_URL}/sites` },
          ],
        },
      }
    : null;
  return (
    <>
      {schema && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />}
      <SitesList />
      <div className="wrap" style={{ paddingTop: 0, paddingBottom: "2rem" }}>
        <p className="muted small" style={{ maxWidth: 640 }}>
          FixMySEO monitors each website you add on a continuous basis. Every crawl checks all public pages for
          technical SEO problems — missing or duplicate title tags, missing meta descriptions, broken internal and
          external links, missing canonical tags, slow page-load times, thin content, missing structured data and
          more. Issues are ranked by severity so you always know what to fix first. Connect a Google Search Console
          property to any site to layer in real search performance data: keyword rankings, click-through rates,
          impressions and index-coverage reports. The combined view lets you correlate technical fixes with ranking
          changes and spot opportunities your competitors are missing. Audits run automatically so your scores stay
          current without any manual effort on your part. Each site gets a score out of 100 that reflects its
          overall technical health; watch the score rise as you work through the issue list. The keyword research
          tab surfaces the queries your pages already rank for and suggests related terms worth targeting, while
          the AI recommendations tab explains each fix in plain language so you know exactly what to change and why.
        </p>
      </div>
    </>
  );
}
