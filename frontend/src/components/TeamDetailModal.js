import React, { useEffect, useState } from "react";
import { ChartBar, Sword, Users } from "@phosphor-icons/react";
import { API_CLIENT, PlayerImagesContext } from "../shared";
import TeamLogo from "./TeamLogo";
import PlayerDetailModal from "./PlayerDetailModal";
import { _ddVersion, toDDragonKey } from "./ddHelpers";
import { ProfileHero, ProfileNav, ProfileTotals } from "./DetailProfile";

const tabs = [{ id: "roster", label: "Effectif", Icon: Users },
  { id: "picks", label: "Picks", Icon: ChartBar }, { id: "bans", label: "Bans", Icon: Sword }];
const roles = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];

function ChampionTable({ rows, bans }) {
  if (!rows.length) return <p className="champion-profile-status">Aucune donnée dans ce périmètre.</p>;
  const headers = bans ? ["Champion", "Côté bleu", "Côté rouge", "Total"] : ["Champion", "Parties", "Victoires"];
  const top = rows[0][bans ? "total" : "picks"] || 1;
  return <section className="champion-section"><div className="analysis-table"><table>
    <thead><tr>{headers.map(label => <th key={label}>{label}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.name}>
      <td><span className="detail-table-identity">
        <img alt="" width="28" height="28" loading="lazy" src={`https://ddragon.leagueoflegends.com/cdn/${_ddVersion}/img/champion/${toDDragonKey(row.name)}.png`} />
        <span>{row.name}<meter min="0" max={top} value={bans ? row.total : row.picks} aria-label={`${row.name} · ${bans ? row.total : row.picks}`} /></span>
      </span></td>
      {(bans ? [row.blue, row.red, row.total] : [row.picks, `${row.wr}%`]).map((value, i) => <td key={headers[i + 1]}>{value}</td>)}
    </tr>)}</tbody>
  </table></div></section>;
}

export default function TeamDetailModal({ team, onClose }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState(false);
  const [view, setView] = useState("roster");
  const [selected, setSelected] = useState(null);
  const photos = React.useContext(PlayerImagesContext) || {};
  useEffect(() => {
    let active = true;
    setDetail(null);
    setError(false);
    API_CLIENT.get(`/teams/${encodeURIComponent(team.id)}`)
      .then(({ data }) => { if (active) setDetail(data); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [team.id]);

  const name = detail?.name || team.name || team.abbr;
  const abbr = detail?.abbr || team.abbr;
  const wins = detail?.wins ?? team.wins ?? 0;
  const losses = detail?.losses ?? team.losses ?? 0;
  const roster = [...(detail?.players || [])].sort((a, b) => Number(Boolean(b.is_starter)) - Number(Boolean(a.is_starter))
    || roles.indexOf(a.position) - roles.indexOf(b.position));

  if (selected) return <PlayerDetailModal player={selected} onClose={() => setSelected(null)} />;

  return <div className="modal-overlay" onClick={onClose}>
    <article className="analysis-profile detail-profile-team" role="dialog" aria-modal="true" aria-label={`Fiche ${name}`} onClick={event => event.stopPropagation()}>
      <ProfileHero title={name} subtitle={[abbr, (detail?.qualified ?? team.qualified) ? "Playoffs" : null].filter(Boolean).join(" · ")}
        avatar={<TeamLogo teamId={team.id} abbr={abbr} size={66} noClick />} onClose={onClose} />
      <div className="champion-profile-content">
        <ProfileTotals items={[["Elo", detail?.elo ?? team.elo, true], ["Victoires", wins], ["Défaites", losses],
          ["Taux de victoire", wins + losses ? `${Math.round(wins * 100 / (wins + losses))}%` : "—"], ["Note collective", detail?.rating ?? team.rating]]} />
        <ProfileNav label="Rubriques de la fiche équipe" tabs={tabs} active={view} onChange={setView} />
        {!detail && <p className="champion-profile-status" role="status">{error ? "Impossible de charger la fiche." : "Chargement de l’effectif…"}</p>}
        {detail && view === "roster" && <section className="champion-section">
          <div className="analysis-table"><table><thead><tr>{["Joueur", "Poste", "Statut", "Note", "Forme", "Potentiel", "Contrat"].map(label => <th key={label}>{label}</th>)}</tr></thead>
            <tbody>{roster.map(player => <tr key={player.id}>
              <td><button className="detail-player-link detail-table-identity" type="button" onClick={() => setSelected(player)}>
                <span className="detail-profile-avatar">{player.name.slice(0, 2).toUpperCase()}
                  {photos[player.name.toLowerCase()] && <img alt="" src={photos[player.name.toLowerCase()]} onError={event => { event.currentTarget.hidden = true; }} />}
                </span>{player.name}
              </button></td>
              <td><span className={`pos-badge pos-${player.position}`}>{player.position}</span></td>
              <td>{player.is_starter ? "Titulaire" : "Réserve"}</td><td>{player.rating ?? "—"}</td><td>{player.avg_perf ?? "—"}</td>
              <td>{player.potential ?? "—"}</td><td>{player.contract_years == null ? "—" : `${player.contract_years} an(s)`}</td>
            </tr>)}</tbody>
          </table></div>
        </section>}
        {detail && view !== "roster" && <ChampionTable key={view} rows={detail.champion_stats?.[view] || []} bans={view === "bans"} />}
      </div>
    </article>
  </div>;
}
