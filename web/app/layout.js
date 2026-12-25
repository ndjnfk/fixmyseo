import "./globals.css";
import Header from "../components/Header";
import Footer from "../components/Footer";
import { SITE_URL } from "../lib/site";

export const metadata = {
  ...(SITE_URL && { metadataBase: new URL(SITE_URL) }),
  title: "FixMySEO",
  description:
    "FixMySEO audits your website, researches keywords, tracks Search Console data and tells you exactly what to fix for better Google rankings.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <Header />
        <main>{children}</main>
        <Footer />
      </body>
    </html>
  );
}
