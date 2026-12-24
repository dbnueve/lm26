import React, { useState } from "react";
import { AnimatePresence } from "framer-motion";
import TeamLogo from "./TeamLogo";
import TeamDetailModal from "./TeamDetailModal";

const StandingsPage = ({ schedule=[], standings, userTeam }) => {
  const [selectedTeam, setSelectedTeam] = useState(null);

  return (
    <div className="animate-slide-up" style={{ display: "flex", flexDirection: "column", gap: 16 }}>

      <div>
        <h2 className="font-heading" style={{ fontSize: 22, letterSpacing: "-0.02em" }}>Classement</h2>
        <div style={{ fontSize: 13, color: "var(--text-2)", marginTop: 2 }}>
          {standings.length} équipes · Cliquez sur une équipe pour les détails
        </div>
      </div>

      <div className="v-panel v-scroll"><table className="v-table">
        <thead><tr>{["#","Équipe","V","D","Victoires","Elo","5 dernières séries","Phase finale"].map(label =>
          <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{standings.map((t,i) => {
          const recent = schedule.filter(m => m.played && m.winner && [m.team1,m.team2].includes(t.id)).slice(-5);
          return <tr key={t.id} data-testid={"standing-"+t.id} aria-selected={t.id===userTeam.id}
            style={{cursor:"pointer"}} onClick={() => setSelectedTeam(t)}>
            <td>{i+1}</td><td><button className="v-identity"><TeamLogo noClick teamId={t.id} abbr={t.abbr} size={26}/>{t.name}</button></td>
            <td style={{color:"var(--success)"}}>{t.wins}</td><td>{t.losses}</td>
            <td>{t.wins+t.losses ? t.win_rate+"%" : "—"}</td><td>{t.elo}</td>
            <td>{recent.length ? recent.map((m,j) => <span key={j} className={"chip "+(m.winner===t.id?"chip-success":"chip-muted")}>{m.winner===t.id?"V":"D"}</span>) : "—"}</td>
            <td>{t.qualified ? <span className="chip chip-accent">Top playoffs</span> : "—"}</td>
          </tr>;
        })}</tbody>
      </table></div>

      <AnimatePresence>
        {selectedTeam && <TeamDetailModal team={selectedTeam} onClose={() => setSelectedTeam(null)} />}
      </AnimatePresence>
    </div>
  );
};

export default StandingsPage;
