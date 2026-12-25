// A small fixture website served on 127.0.0.1 for crawler tests: sitemap, robots, redirects, errors, private links.
import http from "node:http";

const page = (title, body, extra = "") => `<!doctype html><html lang="en"><head><title>${title}</title>
<meta name="description" content="${title} - a description long enough to pass the seventy character minimum rule ok.">
<link rel="canonical" href="CANON">${extra}</head><body>${body}</body></html>`;

export function startFixtureSite() {
  const routes = {};
  const server = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`;
    const url = new URL(req.url, base);
    const h = routes[url.pathname];
    if (!h) { res.writeHead(404, { "content-type": "text/html" }); return res.end("<html><body>nope</body></html>"); }
    h(req, res, base);
  });
  const html = (res, body) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(body); };

  routes["/robots.txt"] = (_q, res, base) => { res.writeHead(200, { "content-type": "text/plain" }); res.end(`User-agent: *\nDisallow: /secret\nSitemap: ${base}/sitemap.xml\n\nUser-agent: GPTBot\nDisallow: /\n`); };
  routes["/sitemap.xml"] = (_q, res, base) => {
    res.writeHead(200, { "content-type": "application/xml" });
    res.end(`<?xml version="1.0"?><urlset><url><loc>${base}/</loc></url><url><loc>${base}/about</loc></url><url><loc>${base}/orphan</loc></url><url><loc>${base}/gone</loc></url></urlset>`);
  };
  routes["/"] = (_q, res, base) => html(res, page("Fixture Home Page Title Example", `<h1>Fixture Home</h1>
    <p>Welcome to the fixture site about kundli matching and tarot reading. ${"Words ".repeat(320)}</p>
    <a href="/about">About us</a> <a href="/services">Services</a> <a href="/redirect">Old link</a>
    <a href="/broken">Broken</a> <a href="/secret/page">Secret</a> <a href="http://127.0.0.1:1/private">Other host</a>
    <a href="http://169.254.169.254/latest/meta-data/">metadata</a> <a href="/loop">loop</a> <a href="/big">big</a>
    <a href="/external-redirect">ext</a> <a href="/doc.pdf">pdf</a> <a href="/guide">Guide</a> <a href="/faq-bad">FAQ</a> <img src="/a.png"><img src="/b.png" alt="b">`).replace("CANON", base + "/"), base);
  routes["/about"] = (_q, res, base) => html(res, page("About the Fixture Team", `<h1>About</h1><h2>Who we are</h2><p>We have 12 years of experience and certified training. ${"More text here. ".repeat(60)}</p>
    <a href="/">Home</a><a href="/services">Services</a>`).replace("CANON", base + "/about"));
  routes["/services"] = (_q, res, base) => html(res, page("Services", `<h1>Services</h1><h1>Second H1</h1><p>Guaranteed results for your health problems. Short.</p><a href="/">Home</a>
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"Service","name":"x"}</script>`).replace("CANON", base + "/other-canonical"));
  routes["/orphan"] = (_q, res, base) => html(res, page("Orphan Page Nobody Links To Me", `<h1>Orphan</h1><p>${"text ".repeat(400)}</p>`).replace("CANON", base + "/orphan"));
  routes["/redirect"] = (_q, res) => { res.writeHead(301, { location: "/about" }); res.end(); };
  routes["/external-redirect"] = (_q, res) => { res.writeHead(302, { location: "http://example.com/" }); res.end(); };
  routes["/loop"] = (_q, res) => { res.writeHead(302, { location: "/loop" }); res.end(); };
  routes["/broken"] = (_q, res) => { res.writeHead(500, { "content-type": "text/html" }); res.end("<html>err</html>"); };
  routes["/gone"] = (_q, res) => { res.writeHead(410); res.end(); };
  routes["/big"] = (_q, res) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<html><body>${"x".repeat(3_000_000)}</body></html>`); };
  routes["/secret/page"] = (_q, res) => html(res, page("Secret", "<h1>secret</h1>"));
  // AEO/GEO fixtures: a well-structured guide (questions answered directly, author, dates, valid FAQPage + Article schema)
  const modified = new Date().toISOString();
  routes["/guide"] = (_q, res, base) => html(res, page("Kundli Matching Guide: Gunas, Doshas and Steps", `
    <h1>Kundli Matching Guide</h1>
    <p>Kundli matching is the Vedic practice of comparing two birth charts before marriage. It scores compatibility out of 36 points and takes about ten minutes online when you know both birth details.</p>
    <h2>What is kundli matching?</h2>
    <p>Kundli matching compares the moon signs and nakshatras of two people across eight categories called kootas, giving a score out of 36 that families use to judge compatibility before a wedding.</p>
    <h2>How many gunas are needed for marriage?</h2>
    <p>Traditionally 18 or more gunas out of 36 is considered acceptable, 25 and above is good, and anything below 18 is usually referred to an astrologer for remedies before the families proceed.</p>
    <h2>Does manglik dosha matter?</h2>
    <h2>Steps to match a kundli online</h2>
    <ol><li>Collect date, time and place of birth for both people.</li><li>Generate both charts.</li><li>Compare the eight kootas.</li><li>Read the total score and doshas.</li></ol>
    <p>According to a 2023 survey, 62% of urban families still ask for a kundli match before an arranged marriage. ${"More detail about each koota and its weight follows here. ".repeat(25)}</p>
    <details><summary>Do I need the exact birth time?</summary><p>Yes, because the ascendant changes every two hours and the moon sign roughly every two and a half days, so an exact time gives an accurate chart and a reliable score.</p></details>
    <p class="author">By Pandit Fixture</p> <a href="https://example.org/source">Source</a> <a href="/">Home</a>
    <script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": [
      { "@type": "Article", headline: "Kundli Matching Guide", author: { "@type": "Person", name: "Pandit Fixture" }, datePublished: "2024-01-10", dateModified: modified },
      { "@type": "FAQPage", mainEntity: [
        { "@type": "Question", name: "What is kundli matching?", acceptedAnswer: { "@type": "Answer", text: "It compares two birth charts across eight kootas." } },
        { "@type": "Question", name: "How many gunas are needed for marriage?", acceptedAnswer: { "@type": "Answer", text: "18 or more out of 36." } },
      ] },
    ] })}</script>`).replace("CANON", base + "/guide"));
  // a bad FAQ page: FAQPage schema with a missing answer and questions that are not visible on the page
  routes["/faq-bad"] = (_q, res, base) => html(res, page("Frequently Asked Questions About Our Services", `<h1>FAQ</h1><p>Short page with hidden FAQ markup. ${"Filler text. ".repeat(40)}</p><a href="/">Home</a>
    <script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: [
      { "@type": "Question", name: "Is the hidden question answered?", acceptedAnswer: { "@type": "Answer", text: "" } },
      { "@type": "Question", name: "Another invisible question?", acceptedAnswer: { "@type": "Answer", text: "Yes but nobody can see it." } },
    ] })}</script>`).replace("CANON", base + "/faq-bad"));
  routes["/noindex"] = (_q, res, base) => html(res, page("Hidden", "<h1>h</h1>", '<meta name="robots" content="noindex,follow">').replace("CANON", base + "/noindex"));

  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((r) => server.close(r)),
    routes,
  })));
}
