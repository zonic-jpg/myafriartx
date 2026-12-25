/**
 * PlanCompare: a side-by-side table of what a brand gets free and what it can pay for.
 * Reusable across the ZonicMe apps: no dependencies beyond React, styled in place, driven by a small config.
 * Two plans sit side by side on every screen; each row says the same thing about both, so nothing is ambiguous.
 */
import React from "react";

export type PlanCell = boolean | string | { value: string; note?: string };
export type PlanCompareConfig = {
  title: string;
  intro?: string;
  accent?: string;
  plans: { name: string; tagline?: string; price?: string; priceNote?: string; cta?: { label: string; onClick: () => void } }[];
  groups: { title: string; rows: { label: string; cells: PlanCell[] }[] }[];
  footnotes?: string[];
};

const INK = "#1d1d1f", INK2 = "#6e6e73", LINE = "#d2d2d7";

function Cell({ c, accent }: { c: PlanCell; accent: string }) {
  if (c === false) return <span aria-label="Not included" style={{ color: "#b0b0b5", fontSize: 20, lineHeight: 1 }}>—</span>;
  if (c === true) {
    return (
      <span aria-label="Included" style={{ display: "inline-flex" }}>
        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="11" fill={accent} /><path d="M6.2 11.4l3.1 3.1 6.4-6.6" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
    );
  }
  const v = typeof c === "string" ? { value: c } : c;
  return (
    <span>
      <span style={{ display: "block", fontSize: 16, fontWeight: 600, color: INK, lineHeight: 1.3 }}>{v.value}</span>
      {v.note ? <span style={{ display: "block", fontSize: 13, color: INK2, lineHeight: 1.4, marginTop: 3 }}>{v.note}</span> : null}
    </span>
  );
}

export function PlanCompare({ config }: { config: PlanCompareConfig }) {
  const accent = config.accent || "#0071e3";
  const cols = `repeat(${config.plans.length}, minmax(0, 1fr))`;
  return (
    <section data-plan-compare style={{ background: "#fff", color: INK, borderRadius: 18, padding: "28px 18px 22px", border: `1px solid ${LINE}` }}>
      <h2 data-plan-title style={{ margin: 0, textAlign: "center", fontSize: "clamp(22px, 3.4vw, 32px)", fontWeight: 700, letterSpacing: "-0.01em", lineHeight: 1.15 }}>{config.title}</h2>
      {config.intro ? <p style={{ margin: "10px auto 0", maxWidth: 620, textAlign: "center", color: INK2, fontSize: 15, lineHeight: 1.5 }}>{config.intro}</p> : null}

      <div style={{ display: "grid", gridTemplateColumns: cols, gap: 14, marginTop: 24, paddingBottom: 18, borderBottom: `1px solid ${LINE}`, textAlign: "center" }}>
        {config.plans.map((p) => (
          <div key={p.name} data-plan={p.name} style={{ minWidth: 0 }}>
            <div style={{ fontSize: "clamp(18px, 2.6vw, 24px)", fontWeight: 700 }}>{p.name}</div>
            {p.tagline ? <div style={{ color: INK2, fontSize: 13, lineHeight: 1.4, marginTop: 4 }}>{p.tagline}</div> : null}
            {p.price ? <div data-plan-price style={{ fontSize: 16, fontWeight: 600, marginTop: 10 }}>{p.price}</div> : null}
            {p.priceNote ? <div style={{ color: INK2, fontSize: 12, lineHeight: 1.4, marginTop: 2 }}>{p.priceNote}</div> : null}
            {p.cta ? <button type="button" data-plan-cta onClick={p.cta.onClick} style={{ marginTop: 12, padding: "9px 18px", borderRadius: 999, border: 0, background: accent, color: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>{p.cta.label}</button> : null}
          </div>
        ))}
      </div>

      {config.groups.map((g) => (
        <div key={g.title} data-plan-group={g.title}>
          <h3 style={{ margin: "26px 0 2px", textAlign: "center", fontSize: 19, fontWeight: 700 }}>{g.title}</h3>
          {g.rows.map((r) => (
            <div key={r.label} data-plan-row={r.label} style={{ padding: "16px 0", borderBottom: `1px solid ${LINE}` }}>
              <div style={{ textAlign: "center", color: INK2, fontSize: 12, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: 10 }}>{r.label}</div>
              <div style={{ display: "grid", gridTemplateColumns: cols, gap: 14, textAlign: "center", alignItems: "start" }}>
                {r.cells.map((c, i) => <div key={i} data-plan-cell={c === false ? "no" : "yes"} style={{ minWidth: 0, padding: "0 4px" }}><Cell c={c} accent={accent} /></div>)}
              </div>
            </div>
          ))}
        </div>
      ))}

      {config.footnotes && config.footnotes.length > 0 ? (
        <div style={{ marginTop: 18, color: INK2, fontSize: 12, lineHeight: 1.6 }}>{config.footnotes.map((f) => <p key={f} style={{ margin: "0 0 4px" }}>{f}</p>)}</div>
      ) : null}
    </section>
  );
}

export default PlanCompare;
