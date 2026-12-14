import React, { useEffect, useState } from "react";
import { API_CLIENT } from "../shared";
import "./MatchupStats.css";

const ROLES = [["TOP", "Top"], ["JUNGLE", "Jungle"], ["MID", "Mid"], ["ADC", "ADC"], ["SUPPORT", "Support"]];
const METRICS = [["gold15", "Δ or à 15 min"], ["cs15", "Δ farm à 15 min"], ["xp15", "Δ XP à 15 min"],
  ["gold_diff", "Δ or final"], ["cs_diff", "Δ farm final"]];
const INITIAL = { source: "pro", role: "MID", league: "", patch: "", champion: "", opponent: "", page: 1 };
const numbers = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const format = value => value == null ? "—" : numbers.format(value);
const signed = value => value > 0 ? "+" + format(value) : format(value);
const patchLabel = patch => patch?.replace(/^16\./, "26.") || "—";
const rate = (wins, games) => games ? format(100 * wins / games) + " %" : "—";
const kda = player => [player.kills, player.deaths, player.assists].map(format).join(" / ");
const camp = side => side === "blue" ? "Bleu" : "Rouge";

function Filter({ label, value, onChange, children, disabled }) {
  return (
    <label>
      {label}
      <select aria-label={label} value={value} onChange={event => onChange(event.target.value)} disabled={disabled}>
        {children}
      </select>
    </label>
  );
}

function IconLink({ url }) {
  return /^https:\/\//i.test(url || "") ? <a href={url} target="_blank" rel="noreferrer">Fiche du match</a> : <span>—</span>;
}

export default function MatchupStats() {
  const [filters, setFilters] = useState(INITIAL);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setError(false);
    API_CLIENT.get("/stats/matchups", { params: filters, signal: request.signal })
      .then(({ data: result }) => { if (!request.signal.aborted) setData(result); })
      .catch(() => { if (!request.signal.aborted) setError(true); })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [filters]);

  const change = (key, value) => {
    setFilters(previous => {
      if (key === "page") return { ...previous, page: value };
      const next = { ...previous, [key]: value, page: 1 };
      if (key === "source") Object.assign(next, { league: "", patch: "" });
      if (key === "league") next.patch = "";
      if (["source", "role", "league", "patch"].includes(key)) next.champion = "";
      if (key !== "opponent") next.opponent = "";
      return next;
    });
  };
  const summary = data?.summary;
  const pages = Math.ceil((summary?.games || 0) / (data?.page_size || 20));
  const columns = filters.source === "pro" ? METRICS : METRICS.filter(([key]) => key !== "cs15" && key !== "xp15");

  return (
    <section className="matchup-stats">
      <h2 className="font-heading">Stats de matchup</h2>
      <div className="matchup-filters">
        <Filter label="Source" value={filters.source} onChange={value => change("source", value)}>
          <option value="pro">Compétitions pro 2026</option>
          <option value="save">Sauvegarde · split en cours</option>
        </Filter>
        <Filter label="Poste" value={filters.role} onChange={value => change("role", value)}>
          {ROLES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </Filter>
        {filters.source === "pro" && (
          <Filter label="Ligue" value={filters.league} onChange={value => change("league", value)}>
            <option value="">Toutes les ligues</option>
            {data?.leagues.map(name => <option key={name} value={name}>{name === "WLDS" ? "Worlds" : name}</option>)}
          </Filter>
        )}
        <Filter label="Patch" value={filters.patch} onChange={value => change("patch", value)}>
          <option value="">Tous les patchs</option>
          {data?.patches.map(patch => <option key={patch} value={patch}>{patchLabel(patch)}</option>)}
        </Filter>
        <Filter label="Champion" value={filters.champion} onChange={value => change("champion", value)} disabled={loading}>
          <option value="">Choisir un champion</option>
          {data?.champions.map(name => <option key={name}>{name}</option>)}
        </Filter>
        <Filter label="Adversaire" value={filters.opponent} onChange={value => change("opponent", value)}
          disabled={loading || !filters.champion}>
          <option value="">Choisir un adversaire</option>
          {data?.opponents.map(row => <option key={row.name} value={row.name}>{row.name} · {row.games} G</option>)}
        </Filter>
      </div>
      {loading && <p role="status">Chargement des matchups…</p>}
      {!loading && error && <p role="alert">Impossible de charger les matchups.</p>}
      {!loading && !error && !data?.champions.length && <p>Aucun matchup pour ces filtres.</p>}
      {!loading && !error && filters.champion && !filters.opponent && !!data?.opponents.length && (
        <div className="matchup-opponents">
          {data.opponents.slice(0, 8).map(row => (
            <button type="button" className="btn-secondary" key={row.name} onClick={() => change("opponent", row.name)}>
              {row.name} · {row.games} G · {rate(row.wins, row.games)}
            </button>
          ))}
        </div>
      )}
      {!loading && !error && filters.opponent && summary?.games === 0 && <p>Aucune rencontre entre ces champions.</p>}
      {!loading && !error && filters.opponent && summary?.games > 0 && (
        <>
          <h3>{filters.champion} contre {filters.opponent}</h3>
          <div className="matchup-summary">
            <div><small>Bilan de {filters.champion}</small><strong>{summary.wins} V · {summary.games - summary.wins} D</strong>
              <span>{rate(summary.wins, summary.games)} · {summary.games} parties</span></div>
            <div><small>Victoire par côté</small>
              <strong>Bleu {rate(summary.blue_wins, summary.blue_games)}</strong>
              <span>Rouge {rate(summary.wins - summary.blue_wins, summary.games - summary.blue_games)}</span></div>
            {columns.map(([key, label]) => (
              <div key={key}><small>{label}</small><strong>{signed(summary[key].value)}</strong>
                <span>{summary[key].games} parties renseignées</span></div>
            ))}
          </div>
          {summary.games < 5 && <p className="matchup-note">Petit échantillon de {summary.games} parties.</p>}
          <h3>Joueurs qui ont joué le matchup</h3>
          <div className="matchup-scroll">
            <table>
              <thead><tr><th>Joueur</th><th>Champion</th><th>Équipe</th><th>Parties</th><th>Victoires</th><th>K / D / A moyen</th><th>Δ or à 15 min</th></tr></thead>
              <tbody>
                {data.players.map((player, index) => (
                  <tr key={player.perspective + index}>
                    <td>{player.name}</td><td>{player.perspective === "own" ? filters.champion : filters.opponent}</td>
                    <td>{player.teams.join(", ") || "—"}</td><td>{player.games}</td><td>{player.wins}</td>
                    <td>{kda({ kills: player.kills.value, deaths: player.deaths.value, assists: player.assists.value })}</td>
                    <td>{signed(player.gold15.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="matchup-games-heading">
            <h3>Parties</h3>
            {pages > 1 && <div>
              <button type="button" className="btn-secondary" disabled={filters.page === 1}
                onClick={() => change("page", filters.page - 1)}>Précédente</button>
              <span>{filters.page} / {pages}</span>
              <button type="button" className="btn-secondary" disabled={filters.page >= pages}
                onClick={() => change("page", filters.page + 1)}>Suivante</button>
            </div>}
          </div>
          <div className="matchup-scroll">
            <table>
              <thead><tr><th>Match</th><th>Patch</th><th>{filters.champion}</th><th>{filters.opponent}</th><th>Côté</th><th>Résultat</th><th>Δ or à 15 min</th>
                {filters.source === "pro" && <th>Source</th>}</tr></thead>
              <tbody>
                {data.games.map(game => (
                  <tr key={game.id}>
                    <td>{[game.league, game.date].filter(Boolean).join(" · ") || "—"}</td>
                    <td>{patchLabel(game.patch)}</td>
                    <td>{game.own.player || "—"} <small>{[game.own.team, kda(game.own)].filter(Boolean).join(" · ")}</small></td>
                    <td>{game.opponent.player || "—"} <small>{[game.opponent.team, kda(game.opponent)].filter(Boolean).join(" · ")}</small></td>
                    <td>{camp(game.side)}</td><td>{game.own.won ? "Victoire" : "Défaite"}</td>
                    <td>{signed(game.own.gold15)}</td>{filters.source === "pro" && <td><IconLink url={game.url} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
