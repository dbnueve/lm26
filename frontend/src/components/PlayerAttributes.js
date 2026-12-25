import React from "react";
import "./AnalysisProfiles.css";

export const ATTRIBUTE_LABELS = { combat: "Combat", farm: "Farm et économie", lane: "Phase de lane",
  vision: "Vision", aggression: "Agressivité", survival: "Survie", consistency: "Régularité", versatility: "Polyvalence" };
const descriptions = { combat: "Participation aux éliminations et part des dégâts rapportée à la part d’or", farm: "Sbires et monstres par minute",
  lane: "Écarts d’or, d’expérience et de farm à 10 et 15 minutes selon disponibilité", vision: "Balises ou score de vision par minute",
  aggression: "Éliminations et participation au premier sang", survival: "Fréquence des morts",
  consistency: "Variation des performances d’une partie à l’autre", versatility: "Diversité des champions sur dix parties, comparée au même poste" };

export function AttributeComparison({ player, starter }) {
  const rows = Object.entries(ATTRIBUTE_LABELS).map(([key, label]) => ({
    label, prospect: player.attribute_profile?.attributes?.[key]?.value,
    current: starter?.attribute_profile?.attributes?.[key]?.value,
  })).filter(row => Number.isFinite(row.prospect) && Number.isFinite(row.current));
  if (rows.length < 3) return null;
  const point = (index, radius) => {
    const angle = 2 * Math.PI * index / rows.length;
    return [180 + radius * Math.sin(angle), 120 - radius * Math.cos(angle)];
  };
  const polygon = value => rows.map((row, i) => point(i, value(row) * .86).join(",")).join(" ");
  return <figure style={{ margin: "10px auto", maxWidth: 420 }}>
    <figcaption style={{ display: "flex", gap: 16, justifyContent: "center" }}>
      <strong style={{ color: "var(--accent)" }}>{player.name}</strong>
      <span style={{ color: "var(--amber)" }}>{starter.name} · pointillés</span>
    </figcaption>
    <svg viewBox="0 0 360 245" width="100%" aria-hidden="true">
      {[25, 50, 75, 100].map(level => <polygon key={level} points={polygon(() => level)}
        fill="none" stroke="currentColor" opacity=".22" />)}
      <polygon points={polygon(row => row.prospect)} stroke="var(--accent)" strokeWidth="2"
        fill="var(--accent)" fillOpacity=".15" />
      <polygon points={polygon(row => row.current)} stroke="var(--amber)" strokeWidth="2"
        strokeDasharray="5 3" fill="none" />
      {rows.map(({ label, prospect, current }, i) => {
        const [x, y] = point(i, 103);
        const anchor = Math.abs(x - 180) < 1 ? "middle" : x > 180 ? "start" : "end";
        return <text key={label} x={x} y={y - 2} textAnchor={anchor} fontSize="11" fill="currentColor">
          {label.replace(" et économie", "").replace("Phase de ", "")}
          <tspan x={x} dy="13" fill="var(--accent)">{prospect}</tspan>
          <tspan fill="var(--amber)"> / {current}</tspan>
        </text>;
      })}
    </svg>
    <details><summary>Écarts par caractéristique</summary>
      {rows.map(({ label, prospect, current }) => <p key={label}>{label} · {prospect} contre {current}
        {" "}({prospect > current ? "+" : ""}{prospect - current})</p>)}
    </details>
  </figure>;
}

export default function PlayerAttributes({ player }) {
  const profile = player.attribute_profile;
  const pool = profile?.attributes?.versatility;

  return <section>
    <h3>Caractéristiques sur 100</h3>
    {player.reserve_stats?.games > 0 && <p>Réserve simulée · {player.reserve_stats.wins} V sur {player.reserve_stats.games} manches
      {" · K/D/A cumulé "}{player.reserve_stats.kills}/{player.reserve_stats.deaths}/{player.reserve_stats.assists}</p>}
    {profile ? <>
      <p>{profile.games} parties · {profile.source}{profile.as_of ? " · Référence 2026" : " · Saison simulée"}</p>
      {profile.role_size > 1 && <p>Performance au poste · {profile.sample_league} {profile.league_rank}/{profile.league_size}
        {profile.role_size > profile.league_size && <> · Toutes ligues {profile.role_rank}/{profile.role_size}</>}</p>}
      <p>Points forts · {Object.entries(profile.attributes).filter(([key]) => ATTRIBUTE_LABELS[key])
        .sort((a,b) => b[1].value - a[1].value).slice(0,2).map(([key]) => ATTRIBUTE_LABELS[key]).join(" · ")}</p>
      {player.training_progress > 0 && <p>Entraînement · {player.training_progress.toFixed(1)} points cumulés · +{player.training_bonus || 0} sur la note globale</p>}
      {(profile.rating_reference != null || profile.opponent_games > 0) && <div className="profile-rating-breakdown">
        {profile.sample_weight != null && <span title="Poids appliqué à la correction de performance selon le nombre de parties">Poids de l’échantillon <strong>{profile.sample_weight} %</strong></span>}
        {profile.rating_reference != null && <span>Référence de carrière <strong>{profile.rating_reference}</strong></span>}
        {profile.performance_adjustment != null && <span>Performances <strong>{profile.performance_adjustment > 0 ? "+" : ""}{profile.performance_adjustment}</strong></span>}
        {profile.opponent_games > 0 && <>
          <span>Correction adversaires <strong>{profile.opponent_adjustment > 0 ? "+" : ""}{profile.opponent_adjustment}</strong></span>
          <span>Elo adverse moyen avant match <strong>{profile.opponent_elo}</strong></span>
        </>}
      </div>}
      <dl className="analysis-attributes">
        {Object.entries(ATTRIBUTE_LABELS).map(([key, label]) => {
          const stat = profile.attributes[key];
          return <div key={key}>
            <dt title={descriptions[key]}>{label}</dt><dd className={stat?.value >= 83 ? "strong" : stat?.value <= 62 ? "low" : ""}
              title={stat ? `${stat.games} parties observées à ce poste` : "Échantillon insuffisant"}>{stat?.value ?? "—"}</dd>
            {stat && <meter min="0" max="100" value={stat.value} aria-label={`${label} : ${stat.value} sur 100`} />}
          </div>;
        })}
      </dl>
    {pool?.distinct_per_ten != null && <p className="v-sub">
      Polyvalence · Sur dix parties tirées parmi {pool.games}, on attend en moyenne
      {" "}<strong>{pool.distinct_per_ten.toLocaleString("fr-FR")}</strong> champions différents,
      contre {pool.role_average.toLocaleString("fr-FR")} pour les {pool.role_size} profils au même poste.
      La note est pondérée par le nombre de parties.
    </p>}
    </> : <p>Échantillon insuffisant pour mesurer les caractéristiques. La note globale reste une estimation de jeu.</p>}
  </section>;
}
