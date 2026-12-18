import React from "react";
import weights from "../goldProbability.json";

const sources = { kills: "Éliminations et assists", towers: "Tours et plaques",
  monsters: "Objectifs neutres", farm_pressure: "Farm et pression" };

export function explainGap(start, end, blue) {
  if (!start || !end || !Object.keys(sources).every(k => Number.isFinite(start[k]) && Number.isFinite(end[k]))) return [];
  return Object.entries(sources).map(([key, label]) => ({
    key, label, value: (end[key] - start[key]) * (blue ? 1 : -1),
  })).filter(row => row.value).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
}

export function checkpoints(gold, blue) {
  return gold.filter(p => weights[p.minute] && Number.isFinite(p.g1) && Number.isFinite(p.g2))
    .map(p => {
      const gap = (p.g1 - p.g2) * (blue ? 1 : -1);
      return { minute: p.minute, gap, sources: p.gap_sources, chance: 100 / (1 + Math.exp(-weights[p.minute] * gap / 1000)) };
    });
}

export default function MatchReview({ details, blue, team }) {
  const points = checkpoints(details.gold_timeline || [], blue);
  if (!points.length) return null;
  const changes = points.slice(1).map((p, i) => ({ ...p, from: points[i].minute,
    breakdown: explainGap(points[i].sources, p.sources, blue),
    swing: p.chance - points[i].chance, gold: p.gap - points[i].gap }))
    .sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing));
  const low = changes.filter(p => p.swing < -5)[0];
  const advice = points[0].gap < -1000 ? "Travailler les premières vagues et les retours en lane en scrim."
    : low ? "Revoir les rotations et les achats entre " + low.from + " et " + low.minute + " minutes."
    : "Revoir le dernier siège et les décisions après les combats.";
  const contests = details.phases?.at(-1)?.contests ?? [];
  const builds = contests[0]?.projected_cores;
  return <section style={{ padding: 18, background: "var(--surface-1)", borderRadius: 12, marginBottom: 16 }}>
    <h3>Rapport d’après-match · {team}</h3>
    <p>Chances de victoire estimées selon l’écart d’or seul · Référence Oracle’s Elixir 2025</p>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
      {points.map(p => <div key={p.minute} style={{ flex: "1 0 110px" }}>
        <strong>{p.minute} min · {Math.round(p.chance)} %</strong>
        <div style={{ height: 6, background: "var(--border)", margin: "8px 0" }}>
          <div style={{ width: p.chance + "%", height: "100%", background: "var(--accent, #65baff)" }} />
        </div>
        {p.gap > 0 ? "+" : ""}{p.gap.toLocaleString("fr-FR")} or
      </div>)}
    </div>
    {changes.map(p => <p key={p.minute} style={{ fontSize: 13 }}>
      {p.from}–{p.minute} min · {p.swing > 0 ? "+" : ""}{p.swing.toFixed(1)} points · variation de l’écart
      {" "}{p.gold > 0 ? "+" : ""}{p.gold.toLocaleString("fr-FR")} or
      {p.breakdown.length > 0 && <span style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 4 }}>
        {p.breakdown.map(row => <span key={row.key}>{row.label} <strong style={{
          color: row.value > 0 ? "var(--success)" : "var(--danger)" }}>
          {row.value > 0 ? "+" : ""}{row.value.toLocaleString("fr-FR")}</strong></span>)}
      </span>}
    </p>)}
    {contests.length > 0 && <p>Fin de partie · {contests.filter(c => c.action === "defence").length} défenses réussies
      {" · "}{contests.at(-1).team === (blue ? 1 : 2) ? "Percée de votre équipe" : "Percée adverse"}</p>}
    {builds?.length === 2 && builds.every(Number.isFinite) &&
      <p>Objets complets estimés par joueur à {contests[0].minute} min · {builds[blue ? 0 : 1]} contre {builds[blue ? 1 : 0]}</p>}
    <strong>Travail conseillé</strong> · {advice}
  </section>;
}
