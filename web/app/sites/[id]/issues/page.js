"use client";
import { useState } from "react";
import { Badge, Card, Chips, Empty } from "../../../../components/ui";
import { useSite } from "../SiteContext";

export default function Issues() {
  const { data } = useSite();
  const { runs, summary, issues, issueMeta = {} } = data;
  const [sev, setSev] = useState("all");
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");
  const [expanded, setExpanded] = useState(null);

  const sevCount = (s) => issues.filter((i) => i.severity === s).length;
  const types = [...new Set(summary.map((s) => s.type))];
  const shown = issues.filter((i) =>
    (sev === "all" || i.severity === sev) &&
    (type === "all" || i.type === type) &&
    (!q || i.url.toLowerCase().includes(q.toLowerCase())));

  const toggle = (key) => setExpanded((prev) => (prev === key ? null : key));

  return (
    <Card flush>
      <div style={{ padding: "16px 20px", display: "grid", gap: 12 }}>
        <div className="row between">
          <Chips value={sev} onChange={setSev} options={[
            { value: "all", label: `All (${issues.length})` },
            { value: "high", label: `High (${sevCount("high")})` },
            { value: "med", label: `Medium (${sevCount("med")})` },
            { value: "low", label: `Low (${sevCount("low")})` },
          ]} />
          <div className="row" style={{ gap: 8 }}>
            <select value={type} onChange={(e) => setType(e.target.value)} style={{ width: "auto" }}>
              <option value="all">All types</option>
              {types.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <input placeholder="Search URL..." value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 200 }} />
          </div>
        </div>
      </div>
      {shown.length === 0 ? (
        <Empty>{runs.some((r) => r.status === "done") ? "No issues match this filter." : "Audit is not complete yet."}</Empty>
      ) : (
        <div className="table-wrap scroll">
          <table>
            <thead><tr><th></th><th>Severity</th><th>Type</th><th>URL</th><th>Detail</th></tr></thead>
            <tbody>
              {shown.slice(0, 500).map((i, n) => {
                const key = `${n}-${i.url}-${i.type}`;
                const isOpen = expanded === key;
                const meta = issueMeta[i.type];
                return (
                  <>
                    <tr
                      key={key}
                      onClick={() => meta?.how && toggle(key)}
                      style={{ cursor: meta?.how ? "pointer" : "default" }}
                    >
                      <td style={{ width: 24, textAlign: "center", color: "var(--muted)", fontSize: 12 }}>
                        {meta?.how ? (isOpen ? "▼" : "▶") : ""}
                      </td>
                      <td><Badge tone={i.severity}>{i.severity}</Badge></td>
                      <td className="nowrap">{i.type}</td>
                      <td><a href={i.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{i.url}</a></td>
                      <td className="muted">{i.detail}</td>
                    </tr>
                    {isOpen && meta?.how && (
                      <tr key={`${key}-fix`} style={{ background: "var(--surface-raised, #f8f9fa)" }}>
                        <td></td>
                        <td colSpan={4} style={{ padding: "10px 14px" }}>
                          <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                            <span style={{ fontWeight: 600, fontSize: 13, color: "var(--accent, #2563eb)", whiteSpace: "nowrap" }}>How to fix:</span>
                            <span style={{ fontSize: 13, color: "var(--fg)" }}>{meta.how}</span>
                          </div>
                        </td>
                      </tr>
                    )}
                  </>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
