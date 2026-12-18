import React, { useState, useMemo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Trophy, Calendar, GameController, Play, Lightning, Shield, TrendUp } from "@phosphor-icons/react";
import TeamLogo from "./TeamLogo";
import PlayerCard from "./PlayerCard";
import PlayerDetailModal from "./PlayerDetailModal";

const ROUND_LABELS = {
  ub_r1:      "UB Round 1",
  ub_final:   "UB Finale",
  lb_r1:      "LB Round 1",
  lb_r2:      "LB Round 2",
  lb_r3:      "LB Round 3",
  lb_final:   "LB Finale",
  grand_final: "Grande Finale",
};

const StatNumber = ({ value, color, label, icon: Icon }) => (
  <div style={{
    background: "var(--surface-2)",
    border: "1px solid var(--border)",
    borderRadius: "var(--radius)",
    padding: "12px 14px",
    display: "flex",
    flexDirection: "column",
    justify: "space-between",
    position: "relative",
    overflow: "hidden"
  }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 }}>
      <span style={{ fontSize: 11, color: "var(--text-2)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</span>
      {Icon && <Icon size={14} style={{ color: color || "var(--text-3)" }} />}
    </div>
    <div className="font-stats" style={{ fontSize: 24, fontWeight: 600, color: color || "var(--text-1)", lineHeight: 1.1 }}>{value}</div>
  </div>
);

const CardHeader = ({ icon: Icon, title, iconColor, badge }) => (
  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 16 }}>
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      {Icon && (
        <div style={{
          padding: 6,
          background: "var(--surface-2)",
          borderRadius: "var(--radius-xs)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center"
        }}>
          <Icon size={15} style={{ color: iconColor || "var(--accent)" }} />
        </div>
      )}
      <span style={{ fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-1)" }}>{title}</span>
    </div>
    {badge && <div>{badge}</div>}
  </div>
);

const StatRow = ({ label, value, valueColor }) => (
  <div style={{
    display: "flex", justifyContent: "space-between", alignItems: "center",
    padding: "9px 12px",
    borderRadius: "var(--radius-xs)",
    background: "var(--surface-2)",
    border: "1px solid var(--border)",
    fontSize: 13,
    marginBottom: 6
  }}>
    <span style={{ color: "var(--text-2)", fontWeight: 500 }}>{label}</span>
    <span className="font-stats" style={{ fontWeight: 600, color: valueColor || "var(--text-1)" }}>{value}</span>
  </div>
);

const Dashboard = ({ userTeam, schedule, standings, splitStatus, phase, patchLabel, playoffsData, onPlayMatch, onPlayPlayoffMatch, onSeasonStart, playMatchLabel, playMatchDisabled }) => {
  const [detailPlayer, setDetailPlayer] = useState(null);

  const nextRegularMatch = useMemo(() =>
    schedule.find(m => !m.played && (m.team1 === userTeam.id || m.team2 === userTeam.id)),
    [schedule, userTeam.id]
  );

  const nextPlayoffMatch = useMemo(() => {
    if (nextRegularMatch || !playoffsData?.active) return null;
    const activeRounds = playoffsData?.active_rounds || [];
    return playoffsData.matches?.find(m =>
      !m.completed &&
      activeRounds.includes(m.round) &&
      (m.team1 === userTeam.id || m.team2 === userTeam.id)
    ) ?? null;
  }, [nextRegularMatch, playoffsData, userTeam.id]);

  const teamStanding = useMemo(() =>
    standings.find(t => t.id === userTeam.id),
    [standings, userTeam.id]
  );

  const starters = useMemo(() =>
    userTeam.players?.filter(p => p.is_starter) || [],
    [userTeam.players]
  );

  const avgRating = starters.length > 0
    ? Math.round(starters.reduce((a, p) => a + p.rating, 0) / starters.length)
    : "-";
  const avgKda = starters.length > 0
    ? (starters.reduce((a, p) => a + p.kda, 0) / starters.length).toFixed(2)
    : "-";
  const avgMoral = starters.length > 0
    ? Math.round(starters.reduce((a, p) => a + p.moral, 0) / starters.length) + "%"
    : "-";

  const currentWeek = schedule.filter(m => !m.played).length > 0
    ? Math.min(...schedule.filter(m => !m.played).map(m => m.week))
    : schedule.length > 0 ? Math.max(...schedule.map(m => m.week)) : 1;
  const weekMatches = schedule.filter(m => m.week === currentWeek);

  return (
    <div className="animate-slide-up" style={{ display: "flex", flexDirection: "column", gap: 20, paddingBottom: 40 }}>

      {/* Header Banner */}
      <header className="dashboard-hero">
        <div className="dashboard-hero-identity">
          <div className="dashboard-hero-logo">
            <TeamLogo teamId={userTeam.id} abbr={userTeam.abbr} size={44} />
          </div>
          <div>
            <span className="chip chip-accent">{userTeam.league || "LEC"}</span>
            <h1>{userTeam.name}</h1>
            <div className="dashboard-context">
              <span>{phase === "preseason" ? "Mercato ouvert" : (splitStatus?.current_split?.label || "Saison régulière")}</span>
              {patchLabel && <span>Patch {patchLabel}</span>}
            </div>
          </div>
        </div>
      </header>

      {/* Bento Grid Top Section */}
      <div className="dashboard-overview">

        {/* 1. Team Overview & Key Stats */}
        <div className="card" style={{ padding: 20, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <CardHeader icon={Shield} title="Aperçu Équipe" iconColor="var(--accent)" />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginBottom: 16 }}>
              <StatNumber value={teamStanding?.rank ? `#${teamStanding.rank}` : "-"} color="var(--accent)" label="Rang" icon={Trophy} />
              <StatNumber value={userTeam.wins} color="var(--success)" label="Victoires" />
              <StatNumber value={userTeam.losses} color="var(--danger)" label="Défaites" />
            </div>
          </div>
          <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-2)", marginBottom: 6 }}>
              <span>Ratio Victoires / Défaites</span>
              <span className="font-stats" style={{ color: "var(--text-1)", fontWeight: 600 }}>
                {userTeam.wins + userTeam.losses > 0 ? Math.round((userTeam.wins / (userTeam.wins + userTeam.losses)) * 100) : 0}%
              </span>
            </div>
            <div className="progress-bar">
              <div className="progress-fill" style={{
                width: `${userTeam.wins + userTeam.losses > 0 ? (userTeam.wins / (userTeam.wins + userTeam.losses)) * 100 : 0}%`,
                background: "var(--success)"
              }} />
            </div>
          </div>
        </div>

        {/* 2. Next Match Hero Card */}
        <div className="card dashboard-match" style={{
          padding: 22,
          background: "linear-gradient(145deg, var(--surface-1) 38%, var(--accent-dim))",
          borderColor: "var(--accent-border)",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          boxShadow: "var(--shadow-accent)"
        }}>
          <CardHeader icon={GameController} title="Prochain match" iconColor="var(--accent)" />

          {phase === "preseason" ? (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} style={{ textAlign: "center", padding: "10px 0" }}>
              <div className="chip chip-amber" style={{ marginBottom: 12, padding: "6px 14px", display: "inline-flex" }}>
                Période de transferts ouverte
              </div>
              <div style={{ fontSize: 13, color: "var(--text-2)", marginBottom: 18 }}>
                Préparez votre effectif avant de lancer le coup d'envoi de la saison officielle.
              </div>
              <button className="btn-primary" style={{ width: "100%", padding: "10px 20px" }} onClick={onSeasonStart} data-testid="start-season-btn">
                <Play size={16} style={{ marginRight: 8 }} />
                Lancer la saison
              </button>
            </motion.div>

          ) : nextRegularMatch ? (() => {
            const oppId = nextRegularMatch.team1 === userTeam.id ? nextRegularMatch.team2 : nextRegularMatch.team1;
            const opp = standings.find(t => t.id === oppId);
            return (
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 0", marginBottom: 16 }}>
                  <div style={{ textAlign: "center", flex: 1 }}>
                    <div style={{ width: 52, height: 52, margin: "0 auto 8px", background: "var(--surface-2)", borderRadius: "var(--radius)", display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid var(--border-strong)" }}>
                      <TeamLogo teamId={userTeam.id} abbr={userTeam.abbr} size={36} />
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>{userTeam.name}</div>
                    <div style={{ fontSize: 11, color: "var(--text-2)" }}>Domicile</div>
                  </div>

                  <div style={{ padding: "0 12px", textAlign: "center" }}>
                    <div className="font-stats" style={{ fontSize: 16, fontWeight: 700, color: "var(--accent)" }}>VS</div>
                    <div style={{ fontSize: 10, color: "var(--text-2)", textTransform: "uppercase", marginTop: 2 }}>Semaine {nextRegularMatch.week}</div>
                  </div>

                  <div style={{ textAlign: "center", flex: 1 }}>
                    <div style={{ width: 52, height: 52, margin: "0 auto 8px", background: "var(--surface-2)", borderRadius: "var(--radius)", display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid var(--border-strong)" }}>
                      <TeamLogo teamId={oppId} abbr={opp?.abbr || oppId} size={36} />
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>{opp?.name || oppId}</div>
                    <div style={{ fontSize: 11, color: "var(--text-2)" }}>Extérieur</div>
                  </div>
                </div>

                <button
                  className="btn-primary"
                  style={{ width: "100%", padding: "10px 20px", opacity: playMatchDisabled ? 0.6 : 1 }}
                  onClick={() => !playMatchDisabled && onPlayMatch(nextRegularMatch)}
                  disabled={playMatchDisabled}
                  data-testid="play-match-btn"
                >
                  <GameController size={18} style={{ marginRight: 8 }} />
                  {playMatchLabel || "Lancer la simulation du match"}
                </button>
              </div>
            );
          })() : nextPlayoffMatch ? (() => {
            const opp = nextPlayoffMatch.team1 === userTeam.id ? nextPlayoffMatch.team2_data : nextPlayoffMatch.team1_data;
            return (
              <div>
                <div style={{ textAlign: "center", marginBottom: 12 }}>
                  <span className="chip chip-accent">PLAYOFFS — {ROUND_LABELS[nextPlayoffMatch.round] || nextPlayoffMatch.round}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                  <div style={{ textAlign: "center", flex: 1 }}>
                    <TeamLogo teamId={userTeam.id} abbr={userTeam.abbr} size={40} />
                    <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4 }}>{userTeam.abbr}</div>
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-2)" }}>VS</div>
                  <div style={{ textAlign: "center", flex: 1 }}>
                    <TeamLogo teamId={opp?.id} abbr={opp?.abbr} size={40} />
                    <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4 }}>{opp?.abbr}</div>
                  </div>
                </div>
                <button className="btn-primary" style={{ width: "100%", padding: "10px 20px" }} onClick={() => onPlayPlayoffMatch?.(nextPlayoffMatch)} data-testid="play-match-btn">
                  <GameController size={18} style={{ marginRight: 8 }} />
                  Jouer le match des Playoffs (Bo5)
                </button>
              </div>
            );
          })() : (
            <div style={{ textAlign: "center", color: "var(--text-2)", fontSize: 13, padding: "20px 0" }}>
              Aucun match programmé pour le moment.
            </div>
          )}
        </div>

        {/* 3. Team Stats Summary */}
        <div className="card" style={{ padding: 20 }}>
          <CardHeader icon={TrendUp} title="Performance Roster" iconColor="var(--success)" />
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <StatRow label="Rating Moyen" value={avgRating} valueColor="var(--accent)" />
            <StatRow label="KDA Moyen" value={avgKda} />
            <StatRow label="Moral Global" value={avgMoral} valueColor="var(--success)" />
            <StatRow label="Effectif Actif" value={`${userTeam.players?.length || 0} joueurs`} />
          </div>
        </div>

      </div>

      {/* Second Row : Standings + Schedule */}
      <div className="dashboard-schedule">

        {/* Standings */}
        <div className="card" style={{ padding: 20 }}>
          <CardHeader icon={Trophy} title="Classement de la Ligue" iconColor="var(--amber)" />
          <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 320, overflowY: "auto" }}>
            {standings.slice(0, 10).map((team, i) => {
              const isUser = team.id === userTeam.id;
              return (
                <div key={team.id} style={{
                  display: "flex", alignItems: "center", gap: 12,
                  padding: "8px 12px",
                  borderRadius: "var(--radius-xs)",
                  background: isUser ? "var(--accent-dim)" : "var(--surface-2)",
                  border: isUser ? "1px solid var(--accent-border)" : "1px solid var(--border)",
                }}>
                  <span className="font-stats" style={{
                    width: 22, textAlign: "center", fontSize: 12,
                    color: i < 3 ? "var(--amber)" : "var(--text-2)",
                    fontWeight: 700,
                  }}>{i + 1}</span>
                  <TeamLogo teamId={team.id} abbr={team.abbr} size={22} />
                  <span style={{ flex: 1, fontSize: 13, fontWeight: isUser ? 700 : 500 }}>{team.name}</span>
                  <span className="font-stats" style={{ fontSize: 12 }}>
                    <span style={{ color: "var(--success)", fontWeight: 700 }}>{team.wins}V</span>
                    <span style={{ color: "var(--text-2)", margin: "0 4px" }}>-</span>
                    <span style={{ color: "var(--danger)", fontWeight: 700 }}>{team.losses}D</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Calendar Week */}
        <div className="card" style={{ padding: 20 }}>
          <CardHeader icon={Calendar} title={`Agenda — Semaine ${currentWeek}`} iconColor="var(--accent)" />
          <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 320, overflowY: "auto" }}>
            {weekMatches.length === 0 ? (
              <div style={{ textAlign: "center", color: "var(--text-2)", padding: 20 }}>Aucun match cette semaine.</div>
            ) : weekMatches.map((m, idx) => {
              const isUserMatch = m.team1 === userTeam.id || m.team2 === userTeam.id;
              const t1 = standings.find(t => t.id === m.team1);
              const t2 = standings.find(t => t.id === m.team2);
              return (
                <div key={idx} style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  padding: "9px 12px",
                  borderRadius: "var(--radius-xs)",
                  background: isUserMatch ? "var(--accent-dim)" : "var(--surface-2)",
                  border: `1px solid ${isUserMatch ? "var(--accent-border)" : "var(--border)"}`,
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1 }}>
                    <TeamLogo teamId={m.team1} abbr={t1?.abbr || m.team1} size={20} />
                    <span style={{ fontSize: 12, fontWeight: m.team1 === userTeam.id ? 700 : 500 }}>{t1?.abbr || m.team1}</span>
                  </div>

                  <div style={{ textAlign: "center", padding: "0 8px" }}>
                    {m.played ? (
                      <span className="font-stats" style={{ fontSize: 12, fontWeight: 700, color: "var(--text-1)" }}>
                        {m.score1} — {m.score2}
                      </span>
                    ) : (
                      <span style={{ fontSize: 11, color: "var(--text-2)", fontWeight: 600 }}>VS</span>
                    )}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, justifyContent: "flex-end" }}>
                    <span style={{ fontSize: 12, fontWeight: m.team2 === userTeam.id ? 700 : 500 }}>{t2?.abbr || m.team2}</span>
                    <TeamLogo teamId={m.team2} abbr={t2?.abbr || m.team2} size={20} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

      </div>

      {/* Starting Roster Section */}
      <div className="card" style={{ padding: 20 }}>
        <CardHeader icon={Lightning} title="Composition Titulaire Active" iconColor="var(--purple)" />
        <div className="dashboard-roster">
          {["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"].map(pos => {
            const player = starters.find(p => p.position === pos);
            return player ? (
              <PlayerCard key={player.id} player={player} onSelect={setDetailPlayer} />
            ) : (
              <div key={pos} className="card" style={{ padding: 24, textAlign: "center", opacity: 0.5, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                <span className={"pos-badge pos-" + pos}>{pos}</span>
                <div style={{ marginTop: 8, fontSize: 12, color: "var(--text-2)", fontWeight: 500 }}>Poste Vacant</div>
              </div>
            );
          })}
        </div>
      </div>

      <AnimatePresence>
        {detailPlayer && (
          <PlayerDetailModal player={detailPlayer} onClose={() => setDetailPlayer(null)} />
        )}
      </AnimatePresence>
    </div>
  );
};

export default Dashboard;
