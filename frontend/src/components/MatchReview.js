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

export function roleSwings(details, start, end, blue) {
  const teams = [details.team1_stats || [], details.team2_stats || []];
  const earned = player => {
    const at = minute => player.gold_timeline?.find(row => row.minute === minute)?.gold_earned;
    const before = at(start), after = at(end);
    return Number.isFinite(before) && Number.isFinite(after) ? after - before : null;
  };
  const rows = [];
  for (const player of teams[blue ? 0 : 1]) {
    const opponent = teams[blue ? 1 : 0].find(other => other.position === player.position);
    if (!player.position || !opponent || player.gold_reconstructed || opponent.gold_reconstructed) continue;
    const own = earned(player), enemy = earned(opponent);
    if (own === null || enemy === null) continue;
    rows.push({ role: player.position, player: player.player_name, opponent: opponent.player_name,
      own, enemy, delta: own - enemy });
  }
  return rows.sort((a, b) => b.delta - a.delta);
}

export function checkpoints(gold, blue) {
  return gold.filter(p => weights[p.minute] && Number.isFinite(p.g1) && Number.isFinite(p.g2))
    .map(p => {
      const gap = (p.g1 - p.g2) * (blue ? 1 : -1);
      return { minute: p.minute, gap, sources: p.gap_sources, chance: 100 / (1 + Math.exp(-weights[p.minute] * gap / 1000)) };
    });
}

export function FightRow({ fight, blue }) {
  const us = blue ? 0 : 1;
  const pair = key => [fight[key][us], fight[key][1-us]].join(" / ");
  const gap = fight.gold_gap * (blue ? 1 : -1);
  return <article style={{paddingBlock: 10, borderBottom: "1px solid var(--border)"}}>
    <strong>{Math.floor(fight.second / 60)}:{String(fight.second % 60).padStart(2, "0")} · {fight.location} · {fight.team === us+1 ? "Combat gagné" : "Combat perdu"}</strong>
    <div>Avant le combat · {gap > 0 ? "+" : ""}{gap.toLocaleString("fr-FR")} or</div>
    <div>Votre équipe / adversaire · Objets terminés {pair("replay_cores")} · Balises proches {pair("vision")} · Morts {pair("casualties")}</div>
    <small>{fight.participants[us].join(", ")} contre {fight.participants[1-us].join(", ")}</small>
    {[us, 1-us].map(side => {
      const flashes = fight.spells?.filter(s => s.side === side + 1 && s.flash);
      const ults = fight.spells?.filter(s => s.side === side + 1 && s.ultimate);
      return flashes && <small key={side}>{side === us ? "Nous" : "Adversaire"} · Ultimes {ults.length} · Flash {flashes.map(s => s.role).join(", ") || "—"}</small>;
    })}
  </article>;
}

export default function MatchReview({ details, blue, team }) {
  const points = checkpoints(details.gold_timeline || [], blue);
  if (!points.length) return null;
  const changes = points.slice(1).map((p, i) => ({ ...p, from: points[i].minute,
    breakdown: explainGap(points[i].sources, p.sources, blue),
    roles: roleSwings(details, points[i].minute, p.minute, blue),
    swing: p.chance - points[i].chance, gold: p.gap - points[i].gap }))
    .sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing));
  const low = changes.filter(p => p.swing < -5)[0];
  const advice = points[0].gap < -1000 ? "Travailler les premières vagues et les retours en lane en scrim."
    : low ? "Revoir les rotations et les achats entre " + low.from + " et " + low.minute + " minutes."
    : "Revoir le dernier siège et les décisions après les combats.";
  const contests = details.phases?.at(-1)?.contests ?? [];
  return <section style={{ padding: 18, background: "var(--surface-1)", borderRadius: 12, marginBottom: 16 }}>
    <div className="v-head"><h3>Rapport d’après-match · {team}</h3>
      {changes.length>0 && <span className="chip chip-accent">Plus forte variation · {changes[0].from}–{changes[0].minute} min</span>}
    </div>
    <p className="v-sub" style={{marginBlock:12}}>Chances de victoire estimées selon l’écart d’or seul · Référence Oracle’s Elixir 2025</p>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
      {points.map(p => <div key={p.minute} style={{ flex: "1 0 110px", background:"var(--surface-2)",padding:12,borderRadius:10,
        borderBottom:"2px solid "+(p.gap>=0?"var(--success)":"var(--danger)") }}>
        <strong>{p.minute} min · {Math.round(p.chance)} %</strong>
        <div style={{ height: 6, background: "var(--border)", margin: "8px 0" }}>
          <div style={{ width: p.chance + "%", height: "100%", background: "var(--accent, #65baff)" }} />
        </div>
        {p.gap > 0 ? "+" : ""}{p.gap.toLocaleString("fr-FR")} or
      </div>)}
    </div>
    {changes.map(p => <div key={p.minute} style={{ fontSize: 13, marginBlock: 12 }}>
      {p.from}–{p.minute} min · {p.swing > 0 ? "+" : ""}{p.swing.toFixed(1)} points · variation de l’écart
      {" "}{p.gold > 0 ? "+" : ""}{p.gold.toLocaleString("fr-FR")} or
      {p.breakdown.length > 0 && <span style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 4 }}>
        {p.breakdown.map(row => <span key={row.key}>{row.label} <strong style={{
          color: row.value > 0 ? "var(--success)" : "var(--danger)" }}>
          {row.value > 0 ? "+" : ""}{row.value.toLocaleString("fr-FR")}</strong></span>)}
      </span>}
      {p.roles.length > 0 && <details style={{ marginTop: 6 }}>
        <summary style={{ cursor: "pointer" }}>Or gagné par poste · {p.from}–{p.minute} min</summary>
        {p.roles.map(row => <div key={row.role} style={{ display: "flex", flexWrap: "wrap",
          justifyContent: "space-between", gap: 8, paddingBlock: 5, borderBottom: "1px solid var(--border)" }}>
          <span>{row.role} · {row.player} {row.own.toLocaleString("fr-FR")} contre {row.opponent} {row.enemy.toLocaleString("fr-FR")}</span>
          <strong>{row.delta > 0 ? "+" : ""}{row.delta.toLocaleString("fr-FR")} or</strong>
        </div>)}
      </details>}
    </div>)}
    {details.engagements?.length > 0 ? <details>
      <summary style={{ cursor: "pointer" }}>Combats · {details.engagements.length} engagements</summary>
      {details.engagements.map((fight, i) => <FightRow key={i} fight={fight} blue={blue} />)}
    </details> : contests.map((c, i) => <p key={i}>{c.minute} min · {c.team === (blue ? 1 : 2) ? "Avantage allié" : "Avantage adverse"}
      {Number.isFinite(c.gold_gap) && " · " + (blue ? c.gold_gap : -c.gold_gap) + " or"}
      {c.replay_cores?.length === 2 && " · Objets terminés " + c.replay_cores[blue ? 0 : 1] + " contre " + c.replay_cores[blue ? 1 : 0]}
    </p>)}
    <strong>Travail conseillé</strong> · {advice}
  </section>;
}
