import React, { useEffect, useState } from "react";
import { ChartBar, Crosshair, Users, X } from "@phosphor-icons/react";
import { API_CLIENT } from "../shared";
import { toDDragonKey } from "./ddHelpers";
import "./AnalysisProfiles.css";

const rate = (wins, games) => games ? `${Math.round(wins * 100 / games)} %` : "—";
const cell = stat => stat?.value == null ? "—" : `${stat.value} (${stat.games} p.)`;
const kda = row => [row.kills, row.deaths, row.assists].map(stat => stat?.value ?? "—").join(" / ");
const labels = { blue: "Bleu", red: "Rouge" };
const views = [
  { id: "overview", label: "Vue d’ensemble", Icon: ChartBar },
  { id: "players", label: "Joueurs et équipes", Icon: Users },
  { id: "matchups", label: "Matchups", Icon: Crosshair },
];

function Breakdown({ title, rows }) {
  if (!rows.length) return null;
  return <section className="champion-section">
    <h3>{title} <small>{rows.length}</small></h3>
    <div className="analysis-table"><table>
      <thead><tr>{["Nom", "Parties", "Victoires", "K/D/A moyen", "Δ or à 15", "Δ CS à 15"].map(name => <th key={name}>{name}</th>)}</tr></thead>
      <tbody>{rows.map((row, i) => <tr key={`${row.name}-${row.context}-${i}`}>
        <td>{labels[row.name] || row.name}{row.context && <small> · {row.context}</small>}</td><td>{row.games}</td>
        <td className={row.wins * 2 > row.games ? "champion-rate-positive" : undefined}>{rate(row.wins, row.games)}</td>
        <td>{kda(row)}</td><td>{cell(row.gold15)}</td><td>{cell(row.cs15)}</td>
      </tr>)}</tbody>
    </table></div>
  </section>;
}

function PatchTrend({ rows }) {
  if (!rows.length) return null;
  const recent = rows.slice(-8);
  return <section className="champion-section champion-trend">
    <h3>Victoires par patch <small>{recent.length} derniers</small></h3>
    <div className="champion-trend-chart">
      {recent.map(row => <div key={row.name} className="champion-trend-point">
        <strong>{rate(row.wins, row.games)}</strong>
        <div className="champion-trend-track"><span style={{ height: `${row.wins * 100 / row.games}%` }} /></div>
        <span>{row.name}</span><small>{row.games} p.</small>
      </div>)}
    </div>
  </section>;
}

export default function ChampionProfile({ champion, role, split, label, initialSource, onClose }) {
  const [source, setSource] = useState(initialSource);
  const [state, setState] = useState({});
  const [view, setView] = useState("overview");
  useEffect(() => {
    let active = true;
    setState({});
    API_CLIENT.get(`/stats/champions/${encodeURIComponent(champion.name)}`, { params: { source, role, split } })
      .then(({ data }) => { if (active) setState({ data, source }); })
      .catch(() => { if (active) setState({ error: true }); });
    return () => { active = false; };
  }, [champion.name, role, source, split]);

  useEffect(() => {
    function dismiss(event) { if (event.key === "Escape") onClose(); }
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [onClose]);

  const detail = state.source === source && state.data;
  const overview = source === initialSource ? champion : detail && { picks: detail.summary.games, bans: detail.bans,
    win_rate: detail.summary.games ? Math.round(detail.summary.wins * 100 / detail.summary.games) : null,
    presence: detail.total && !role ? Math.min(100, Math.round((detail.summary.games + detail.bans) * 100 / detail.total)) : null };
  const context = source === "save" ? (initialSource === "save" ? label : "Matchs de la sauvegarde") : "Matchs pros 2026";
  const splash = `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${encodeURIComponent(toDDragonKey(champion.name))}_0.jpg`;
  const hasDetail = detail && !detail.archived_summary && detail.summary.games > 0;

  return <div className="modal-overlay" onClick={onClose}>
    <article role="dialog" aria-modal="true" aria-label={`Fiche ${champion.name}`} className="analysis-profile"
      onClick={event => event.stopPropagation()}>
      <header className="champion-profile-hero" style={{ "--champion-splash": `url("${splash}")` }}>
        <div className="champion-profile-identity"><p>{context}{role && ` · ${role}`}</p><h2>{champion.name}</h2></div>
        <button type="button" className="champion-profile-close" onClick={onClose} aria-label="Fermer" autoFocus><X size={20} /></button>
      </header>
      <div className="champion-profile-content">
      {overview && <dl className="analysis-totals champion-profile-totals">
        {[["Picks", overview.picks], ["Bans", overview.bans], ["Présence", overview.presence == null ? "—" : `${overview.presence} %`],
          ["Victoires", overview.win_rate == null ? "—" : `${overview.win_rate} %`],
          ["K/D/A moyen", detail ? kda(detail.summary) : "—"]].map(([key, value]) => <div key={key} className={key === "Victoires" ? "champion-win-card" : undefined}><dt>{key}</dt><dd>{value}</dd></div>)}
      </dl>}
      <div className="champion-profile-toolbar">
        <nav aria-label="Rubriques de la fiche champion">
          {views.map(({ id, label: text, Icon }) => <button key={id} type="button" aria-pressed={view === id}
            onClick={() => setView(id)}><Icon size={16} aria-hidden="true" />{text}</button>)}
        </nav>
        <select aria-label="Source de la fiche" value={source} onChange={event => setSource(event.target.value)}>
          <option value="save">Sauvegarde</option><option value="pro">Matchs pros 2026</option>
        </select>
      </div>
      {detail?.archived_summary && <p className="champion-profile-status">Cette ancienne archive conserve uniquement les totaux du split.</p>}
      {!detail && <p role="status" className="champion-profile-status">{state.error ? "Impossible de charger la fiche." : "Chargement de la fiche…"}</p>}
      {detail && !detail.archived_summary && !detail.summary.games && <p className="champion-profile-status">Aucune partie dans ce périmètre.</p>}
      {hasDetail && view === "overview" && <>
        <PatchTrend rows={detail.patches} />
        <Breakdown title="Par poste" rows={detail.roles} />
        <Breakdown title="Par côté" rows={detail.sides} />
        <Breakdown title="Historique des patchs" rows={detail.patches} />
      </>}
      {hasDetail && view === "players" && <>
        <Breakdown title="Joueurs" rows={detail.players} />
        <Breakdown title="Équipes" rows={detail.teams} />
      </>}
      {hasDetail && view === "matchups" && <Breakdown title="Matchups directs" rows={detail.matchups} />}
      </div>
    </article>
  </div>;
}
