import Link from "next/link";

export const metadata = { title: "Page not found | FixMySEO" };

export default function NotFound() {
  return (
    <div className="wrap page" style={{ textAlign: "center", paddingTop: "4rem" }}>
      <h1>404 — Page not found</h1>
      <p className="muted">The page you were looking for doesn&apos;t exist.</p>
      <Link href="/">Go to home</Link>
    </div>
  );
}
