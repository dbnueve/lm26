import React from "react";
import "./AnalysisProfiles.css";

export const ATTRIBUTE_LABELS = { combat: "Combat", farm: "Farm et économie", lane: "Phase de lane",
  vision: "Vision", aggression: "Agressivité", survival: "Survie", consistency: "Régularité", versatility: "Polyvalence" };
const descriptions = { combat: "Participation aux éliminations et part des dégâts rapportée à la part d’or", farm: "Sbires et monstres par minute",
  lane: "Écarts d’or, d’expérience et de farm à 10 et 15 minutes selon disponibilité", vision: "Balises ou score de vision par minute",
  aggression: "Éliminations et participation au premier sang", survival: "Fréquence des morts",
  consistency: "Variation des performances d’une partie à l’autre", versatility: "Diversité des champions effectivement joués au poste" };

export default function PlayerAttributes({ player }) {
  const profile = player.attribute_profile;

  return <section>
    <h3>Caractéristiques sur 100</h3>
    {profile ? <>
      <p>{profile.games} parties · {profile.source}{profile.as_of ? " · Référence 2026" : " · Saison simulée"}</p>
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
    </> : <p>Échantillon insuffisant pour mesurer les caractéristiques. La note globale reste une estimation de jeu.</p>}
  </section>;
}
