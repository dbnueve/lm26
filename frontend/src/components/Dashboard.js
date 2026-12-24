import React, { useState, useMemo } from "react";
import { AnimatePresence } from "framer-motion";
import { Trophy, Calendar } from "@phosphor-icons/react";
import SquadTable from "./SquadTable";
import TeamLogo from "./TeamLogo";
import PlayerDetailModal from "./PlayerDetailModal";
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

const Dashboard = ({ season, navigate, unread, userTeam, schedule, standings, splitStatus, phase, patchLabel, playoffsData, onPlayMatch, onPlayPlayoffMatch, onSeasonStart, playMatchLabel, playMatchDisabled }) => {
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
  const next = nextRegularMatch || nextPlayoffMatch;
  const opponent = m => m.team1 === userTeam.id ? m.team2 : m.team1;
  const team = id => standings.find(t => t.id === id) || {id, abbr:id};
  const upcoming = schedule.filter(m => !m.played && [m.team1,m.team2].includes(userTeam.id)).slice(1,4);
  const pre = phase === "preseason";
  const tired = starters.filter(p => p.fatigue >= 60);
  return (<div className="v-stack">
    <header className="v-head">
      <div><h1 className="v-title">Bureau du manager</h1>
        <p className="v-sub">{[userTeam.name,userTeam.league,season,pre?"Mercato":splitStatus?.current_split?.label,"Semaine "+currentWeek].filter(Boolean).join(" · ")}</p>
      </div>
      {patchLabel && <span className="chip chip-muted">Patch {patchLabel}</span>}
    </header>
    <div className="v-columns">
      <div className="v-stack">
        <section className="v-panel v-fixture">
          <span className="chip chip-accent">{pre?"Présaison":nextPlayoffMatch?"Playoffs":next?"Prochain match":"Fin du calendrier"}</span>
          <div className="v-duel">
            <div><TeamLogo teamId={userTeam.id} abbr={userTeam.abbr} size={62}/>{userTeam.name}</div>
            {next && <><small>VS</small><div><TeamLogo teamId={opponent(next)} abbr={team(opponent(next)).abbr} size={62}/>{team(opponent(next)).name || team(opponent(next)).abbr}</div></>}
          </div>
          {pre ? <button className="btn-primary" data-testid="start-season-btn" onClick={onSeasonStart}>Lancer la saison →</button> :
            next ? <button className="btn-primary" disabled={playMatchDisabled} data-testid="play-match-btn"
              onClick={() => nextRegularMatch ? onPlayMatch(next) : onPlayPlayoffMatch(next)}>{playMatchLabel || "Jouer le match"} →</button> :
            <button className="btn-secondary" onClick={() => navigate("playoffs")}>Voir les playoffs</button>}
        </section>
        <section className="v-panel"><div className="v-head"><h3>Composition titulaire</h3><button className="v-link" onClick={() => navigate("roster")}>Effectif →</button></div>
          <SquadTable players={starters} onSelect={setDetailPlayer}/>
          <p className="v-row v-sub">Note moyenne {avgRating} · KDA {avgKda} · Moral {avgMoral}</p>
        </section>
      </div>
      <aside className="v-stack">
        <section className="v-panel"><div className="v-head"><h3>À surveiller</h3></div>
          {[[ "inbox", unread ? unread+" message(s) non lu(s)" : "Boîte mail à jour"],
            ["scouting","Suivre la relève"],
            ["training",tired.length ? "Fatigue élevée · "+tired.map(p=>p.name).join(", ") : "Programme de la semaine"],
            pre ? ["negotiations","Examiner les offres"] : ["tactics","Ajuster les tactiques"]].map(([page,label]) =>
              <button key={page} className="v-row" style={{width:"100%",textAlign:"left"}} onClick={() => navigate(page)}>{label}<b className="v-link">→</b></button>)}
        </section>
        <section className="v-panel"><div className="v-head"><h3>{nextRegularMatch ? "Après "+(team(opponent(nextRegularMatch)).name || opponent(nextRegularMatch)) : "Calendrier"}</h3><button className="v-link" onClick={() => navigate("schedule")}>Tout voir →</button></div>
          {upcoming.map((m,i) => <div className="v-row" key={m.id || i}><span className="v-identity"><TeamLogo teamId={opponent(m)} abbr={team(opponent(m)).abbr} size={26}/>{team(opponent(m)).name || opponent(m)}</span><span className="v-sub">Sem. {m.week}</span></div>)}
          {!upcoming.length && <p className="v-row v-sub">Aucune autre rencontre prévue.</p>}
        </section>
        <section className="v-panel"><div className="v-head"><h3>État du groupe</h3><b className="v-link">{avgRating} / 100</b></div>
          <div className="v-row"><span>Moral · {avgMoral}</span><span>Fatigue · {starters.length ? Math.round(starters.reduce((sum,p)=>sum+p.fatigue,0)/starters.length)+"%" : "—"}</span></div></section>
        <button className="v-panel" onClick={() => navigate("standings")}><span className="v-row"><b>Classement · {teamStanding?.rank ? "#"+teamStanding.rank : "—"}</b>{userTeam.wins} V · {userTeam.losses} D →</span></button>
      </aside>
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
      <AnimatePresence>
        {detailPlayer && (
          <PlayerDetailModal player={detailPlayer} onClose={() => setDetailPlayer(null)} />
        )}
      </AnimatePresence>
    </div>
  );
};

export default Dashboard;
