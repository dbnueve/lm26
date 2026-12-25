import React, { useState } from "react";
import DetailPage from "./DetailPage";
import ChampionProfile from "./ChampionProfile";
import { motion } from "framer-motion";
import { ChartBar, Shield, Sword } from "@phosphor-icons/react";
import { API_CLIENT, PlayerImagesContext, toFlag, formatMoney } from "../shared";
import { _ddVersion, toDDragonKey } from "./ddHelpers";
import PlayerAttributes from "./PlayerAttributes";
import { ProfileHero, ProfileNav, ProfileTotals } from "./DetailProfile";

// ─── Shared PlayerDetailModal ────────────────────────────────────────────────
// Used in Scouting, Roster, Negotiations and Dashboard.
// Pass `actions` prop to render buttons below the stats (sign, offer, swap…).
const PlayerDetailModal = ({ player, onClose, actions = null }) => {
  const playerImages = React.useContext(PlayerImagesContext);
  const [tab, setTab] = useState("overview");
  const [champion, setChampion] = useState(null);
  const [scores, setScores] = useState(null);
  const playerId = player?.id;
  React.useEffect(() => {
    if (!playerId || tab !== "champions") return;
    let active = true;
    setScores(null);
    API_CLIENT.get(`/players/${encodeURIComponent(playerId)}/mastery`)
      .then(({ data }) => { if (active) setScores({ playerId, data }); })
      .catch(() => { if (active) setScores({ playerId, data: {} }); });
    return () => { active = false; };
  }, [playerId, tab]);
  if (!player) return null;

  const yearlyPool = Object.entries(player.champion_pool_year_stats ?? {});
  const simulatedSeason = player.champion_pool_year > 2026;
  const showYearlyPool = simulatedSeason || yearlyPool.length > 0;
  const pool = showYearlyPool ? yearlyPool : (player.champion_pool ?? [])
    .map(champion => [champion, { games: player.champion_pool_games?.[champion] }]);
  const poolLabel = showYearlyPool
    ? `Pool ${player.champion_pool_year} · ${simulatedSeason ? "Matchs de la sauvegarde" : "Matchs pros · Oracle’s Elixir"}`
    : { Simulation: "Pool simulé", "Oracle's Elixir": "Pool récent · Matchs pros · Oracle’s Elixir" }[player.champion_pool_source];

  const imgUrl = playerImages[player.name.toLowerCase()];
  const teamLabel = player.current_team || player.team_abbr || "";
  const leagueLabel = player.league || "";


  const tabs = [
    { id: "overview",  label: "Aperçu", Icon: Shield },
    { id: "stats",     label: "Stats", Icon: ChartBar },
    { id: "champions", label: "Champions", Icon: Sword },
  ];

  const sigChamp = player.champion_signature;
  const sigSplashKey = sigChamp ? toDDragonKey(sigChamp) : null;
  const splashUrl = sigSplashKey
    ? `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${sigSplashKey}_0.jpg`
    : null;

  return (
    <DetailPage kind="Joueurs" title={player.name} onBack={onClose}>
      <article className="analysis-profile detail-profile-player">
        <ProfileHero title={player.name} image={splashUrl}
          subtitle={[toFlag(player.nationality), player.position, teamLabel, leagueLabel, player.age != null && `${player.age} ans${player.age_estimated || player.scouting_evidence?.source === "catalogue" ? " (estimation)" : ""}`].filter(Boolean).join(" · ")}
          avatar={<span className="detail-profile-avatar">{player.name.slice(0, 2).toUpperCase()}
            {imgUrl && <img loading="lazy" src={imgUrl} alt="" onError={e => { e.currentTarget.hidden = true; }} />}
          </span>} />
        <div className="champion-profile-content detail-profile-player-content">
          <ProfileTotals items={[["Note globale", `${player.rating}/100`, true],
            [player.potential_range ? "Potentiel estimé" : "Potentiel", player.potential_range?.join("–") ?? player.potential],
            ["KDA", player.kda?.toFixed(2)], ["CS/min", player.cs_min?.toFixed(1)]]} />
          <ProfileNav label="Rubriques de la fiche joueur" tabs={tabs} active={tab} onChange={setTab} />

          {/* ── OVERVIEW TAB ─────────────────────────────────────────────────── */}
          {tab === "overview" && (
            <>
              {pool.length > 0 && <div className="detail-strip">
                <strong>{poolLabel || "Pool de champions"}</strong>
                {[...pool].sort((a,b) => (b[1]?.games || 0) - (a[1]?.games || 0)).slice(0,3).map(([name, stats]) =>
                  <button type="button" key={name} onClick={() => setChampion(name)}>{name}
                    {stats?.games != null && <span> · {stats.games} p.</span>}</button>)}
              </div>}
              <PlayerAttributes player={player} />
              {player.partnerships && <details>
                <summary>Duos en compétition nationale</summary>
                {Object.entries(player.partnerships).sort((a,b) => b[1].games-a[1].games).map(([id, duo]) =>
                  <p key={id}>{duo.name} · {duo.games} manches · {Math.round(100*duo.wins/duo.games)} % de victoires</p>)}
              </details>}
              {/* Morale + Fatigue */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                {[
                  { label: "Moral",   value: player.moral ?? 0,    color: (player.moral ?? 0) > 70 ? "var(--success)" : (player.moral ?? 0) > 40 ? "var(--amber)" : "var(--danger)" },
                  { label: "Fatigue", value: player.fatigue ?? 0,  color: (player.fatigue ?? 0) > 70 ? "var(--danger)" : (player.fatigue ?? 0) > 40 ? "var(--amber)" : "var(--success)" },
                ].map(({ label, value, color }) => (
                  <div key={label} style={{ background: "var(--surface-1)", borderRadius: 6, padding: "12px 14px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 8 }}>
                      <span style={{ color: "var(--text-2)" }}>{label}</span>
                      <span className="font-stats" style={{ fontWeight: 700, color }}>{value}%</span>
                    </div>
                    <div style={{ height: 6, background: "var(--border)", borderRadius: 3 }}>
                      <motion.div initial={{ width: 0 }} animate={{ width: value + "%" }} transition={{ duration: 0.5, ease: "easeOut" }}
                        style={{ height: "100%", borderRadius: 3, background: color }} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Performance tiles */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
                {[
                  { label: "Kill Part.", value: player.kp != null ? player.kp + "%" : "—" },
                  { label: "Salaire",    value: player.salary == null ? "—" : formatMoney(player.salary) + "/an" },
                  { label: "Transfert",  value: formatMoney(player.transfer_value ?? 0) },
                ].map(({ label, value }) => (
                  <div key={label} style={{ background: "var(--surface-1)", borderRadius: 4, padding: "10px 12px", textAlign: "center" }}>
                    <div style={{ fontSize: 11, color: "var(--text-2)", marginBottom: 4 }}>{label}</div>
                    <div className="font-stats" style={{ fontWeight: 700, fontSize: 15 }}>{value}</div>
                  </div>
                ))}
              </div>

              {/* Signature champion highlight */}
              {sigChamp && (
                <div style={{ display: "flex", alignItems: "center", gap: 14, background: "var(--surface-1)", borderRadius: 6, padding: "12px 16px", border: "1px solid var(--border)" }}>
                  <img loading="lazy"
                    src={`https://ddragon.leagueoflegends.com/cdn/${_ddVersion}/img/champion/${sigSplashKey}.png`}
                    alt={sigChamp}
                    style={{ width: 44, height: 44, borderRadius: 6, objectFit: "cover", border: "1px solid var(--border)" }}
                    onError={e => { e.currentTarget.style.display = "none"; }}
                  />
                  <div>
                    <div style={{ fontSize: 11, color: "var(--text-2)", textTransform: "uppercase", letterSpacing: 1 }}>Champion signature</div>
                    <div style={{ fontWeight: 700, fontSize: 16 }}>{sigChamp}</div>
                    <div style={{ fontSize: 11, color: "var(--text-2)" }}>
                      {player.champion_signature_games} {player.champion_signature_games === 1 ? "partie" : "parties"} au poste {player.position}
                    </div>
                  </div>
                </div>
              )}

              {actions}
            </>
          )}

          {/* ── STATS TAB ────────────────────────────────────────────────────── */}
          {tab === "stats" && (
            <>
              {/* Detailed match history */}
              {player.match_history?.length > 0 ? (
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, color: "var(--text-2)", marginBottom: 10 }}>
                    Historique des matchs
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {[...player.match_history].reverse().map((m, i) => {
                      const champKey = m.champion ? toDDragonKey(m.champion) : null;
                      const scoreColor = m.score >= 8 ? "var(--amber)" : m.score >= 6 ? "var(--success)" : m.score >= 4 ? "var(--text-1)" : "var(--danger)";
                      return (
                        <div key={i} style={{
                          display: "grid", gridTemplateColumns: "28px 1fr auto",
                          alignItems: "center", gap: 10,
                          padding: "8px 12px",
                          background: "var(--surface-1)", borderRadius: 6,
                          border: `1px solid ${m.won ? "rgba(34,197,94,0.15)" : "rgba(239,68,68,0.1)"}`,
                        }}>
                          {/* W/L badge */}
                          <div style={{
                            width: 28, height: 28, borderRadius: 4,
                            display: "flex", alignItems: "center", justifyContent: "center",
                            fontWeight: 800, fontSize: 12,
                            background: m.won ? "rgba(34,197,94,0.15)" : "rgba(239,68,68,0.12)",
                            color: m.won ? "var(--success)" : "var(--danger)",
                          }}>
                            {m.won ? "V" : "D"}
                          </div>

                          {/* Champion + opponent */}
                          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                            {champKey && (
                              <img loading="lazy"
                                src={`https://ddragon.leagueoflegends.com/cdn/${_ddVersion}/img/champion/${champKey}.png`}
                                alt={m.champion}
                                style={{ width: 28, height: 28, borderRadius: 4, flexShrink: 0 }}
                                onError={e => { e.currentTarget.style.display = "none"; }}
                              />
                            )}
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                {m.champion || "—"}
                              </div>
                              <div style={{ fontSize: 11, color: "var(--text-2)" }}>
                                vs {m.opponent || "?"}{m.week ? ` · S${m.week}` : ""}
                              </div>
                            </div>
                          </div>

                          {/* KDA + score */}
                          <div style={{ textAlign: "right", flexShrink: 0 }}>
                            <div className="font-stats" style={{ fontWeight: 700, color: scoreColor, fontSize: 15 }}>
                              {m.score?.toFixed(1)}
                            </div>
                            <div style={{ fontSize: 11, color: "var(--text-2)" }}>
                              {m.kda?.toFixed(2)} KDA
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: "center", padding: "32px 0", color: "var(--text-2)", fontSize: 13 }}>
                  Aucun match joué pour l'instant
                </div>
              )}

              {actions}
            </>
          )}

          {/* ── CHAMPIONS TAB ────────────────────────────────────────────────── */}
          {tab === "champions" && (
            <>
              {poolLabel && (
                <p style={{ color: "var(--text-2)", marginBottom: 10 }}>
                  {poolLabel}
                </p>
              )}
              {pool.length > 0 ? (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                  {pool.map(([champ, { games, winrate, kda }], i) => {
                    const key = toDDragonKey(champ);
                    const playRate = games ? `${games} match${games === 1 ? "" : "s"}` : null;
                    const rateColor = i === 0 ? "var(--amber)" : i === 1 ? "var(--accent)" : "var(--text-2)";
                    return (
                      <div key={champ} style={{ background: "var(--surface-1)", borderRadius: 6, overflow: "hidden", border: "1px solid var(--border)" }}>
                        <div style={{ position: "relative", height: 90, overflow: "hidden" }}>
                          <img loading="lazy"
                            src={`https://ddragon.leagueoflegends.com/cdn/img/champion/loading/${key}_0.jpg`}
                            alt={champ}
                            style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center top" }}
                            onError={e => { e.currentTarget.style.display = "none"; }}
                          />
                          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to top, rgba(0,0,0,0.7) 0%, transparent 60%)" }} />
                          <img loading="lazy"
                            src={`https://ddragon.leagueoflegends.com/cdn/${_ddVersion}/img/champion/${key}.png`}
                            alt=""
                            style={{ position: "absolute", bottom: 6, left: 6, width: 24, height: 24, borderRadius: 4, border: "1px solid var(--border)" }}
                            onError={e => { e.currentTarget.style.display = "none"; }}
                          />
                        </div>
                        <div style={{ padding: "8px 10px" }}>
                <button className="detail-player-link" type="button" onClick={() => setChampion(champ)}>{champ}</button>
                          {scores?.playerId === playerId && scores?.data?.[champ] != null &&
                            <div style={{ fontSize: 12, marginTop: 4, color: "var(--text-2)" }}
                              title="Estimation au poste actuel selon les matchs connus à cette date et les scrims">
                              Maîtrise · {scores.data[champ]}/100
                            </div>}
                          <div style={{ fontSize: 11, color: rateColor, marginTop: 2 }}>{playRate}</div>
                          {showYearlyPool && (
                            <div style={{ fontSize: 11, color: "var(--text-2)", marginTop: 4 }}>
                              Victoires {winrate == null ? "—" : `${winrate.toLocaleString("fr-FR")} %`} · K/D/A {kda == null ? "—" : kda.toLocaleString("fr-FR")}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div style={{ textAlign: "center", padding: "40px 0", color: "var(--text-2)" }}>
                  {simulatedSeason ? "Aucune partie jouée cette saison" : "Aucun champion enregistré"}
                </div>
              )}

              {/* Champions joués dans la save */}
              {(() => {
                const playedMap = {};
                (player.match_history || []).forEach(m => {
                  if (!m.champion) return;
                  if (!playedMap[m.champion]) playedMap[m.champion] = { games: 0, wins: 0 };
                  playedMap[m.champion].games++;
                  if (m.won) playedMap[m.champion].wins++;
                });
                const sorted = Object.entries(playedMap).sort((a, b) => b[1].games - a[1].games);
                if (!sorted.length) return null;
                return (
                  <div style={{ marginTop: 8 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, color: "var(--text-2)", marginBottom: 10 }}>
                      Champions joués (save actuelle)
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {sorted.map(([champ, { games, wins }]) => {
                        const key = toDDragonKey(champ);
                        const wr = games > 0 ? Math.round((wins / games) * 100) : 0;
                        const wrColor = wr >= 60 ? "var(--success)" : wr >= 45 ? "var(--amber)" : "var(--danger)";
                        return (
                          <div key={champ} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 10px", background: "var(--surface-1)", borderRadius: 6 }}>
                            <img loading="lazy"
                              src={`https://ddragon.leagueoflegends.com/cdn/${_ddVersion}/img/champion/${key}.png`}
                              alt={champ}
                              style={{ width: 28, height: 28, borderRadius: 4, flexShrink: 0 }}
                              onError={e => { e.currentTarget.style.display = "none"; }}
                            />
                <button className="detail-player-link" style={{ flex: 1 }} type="button" onClick={() => setChampion(champ)}>{champ}</button>
                            <div style={{ fontSize: 12, color: "var(--text-2)" }}>{games}G</div>
                            <div style={{ fontSize: 13, fontWeight: 700, color: wrColor, minWidth: 38, textAlign: "right" }}>{wr}%</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {actions}
            </>
          )}
        </div>
      </article>
      {champion && <ChampionProfile champion={{name:champion}} role={player.position} split="current"
        initialSource={simulatedSeason ? "save" : "pro"} onClose={() => setChampion(null)} />}
    </DetailPage>
  );
};

export default PlayerDetailModal;
