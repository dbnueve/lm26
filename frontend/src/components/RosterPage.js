import React, { useState } from "react";
import { AnimatePresence } from "framer-motion";
import { X, ArrowsClockwise } from "@phosphor-icons/react";
import SquadTable, { Identity } from "./SquadTable";
import { ATTRIBUTE_LABELS } from "./PlayerAttributes";
import PlayerDetailModal from "./PlayerDetailModal";
import { API_CLIENT } from "../shared";



const RosterPage = ({ userTeam, onSwapPlayers, phase, refresh }) => {
  const [loanError, setLoanError] = useState("");
  const [busy, setBusy] = useState(false);
  const loan = async p => {
    if (!window.confirm("Prêter " + p.name + " jusqu’aux playoffs ? Le club garde son salaire à charge et le joueur sera indisponible.")) return;
    setBusy(true);
    setLoanError("");
    try {
      await API_CLIENT.post("/roster/loan/" + encodeURIComponent(p.id));
      await refresh();
    } catch (e) {
      setLoanError(e.response?.data?.detail || "Prêt impossible.");
    } finally {
      setBusy(false);
    }
  };
  const [swapMode, setSwapMode]             = useState(false);
  const [selectedForSwap, setSelectedForSwap] = useState(null);
  const [detailPlayer, setDetailPlayer]     = useState(null);

  const players = userTeam.players || [];
  const [picked,setPicked] = useState(null);
  const [contracts,setContracts] = useState(false);
  const available = players.filter(p => !p.development_loan);
  const active = available.find(p => p.id === picked) || available.find(p => p.is_starter) || available[0];
  const pool = Object.entries(active?.champion_pool_year_stats || {}).sort((a,b) => b[1].games-a[1].games).slice(0,3);

  const handleSwap = (player) => {
    if (!swapMode) {
      setSwapMode(true);
      setSelectedForSwap(player);
    } else {
      if (player.position === selectedForSwap.position && player.id !== selectedForSwap.id) {
        onSwapPlayers(selectedForSwap.id, player.id);
      }
      setSwapMode(false);
      setSelectedForSwap(null);
    }
  };

  const cancelSwap = () => { setSwapMode(false); setSelectedForSwap(null); };

  return (
    <div className="animate-slide-up" style={{ display: "flex", flexDirection: "column", gap: 20 }}>

      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h2 className="font-heading" style={{ fontSize: 22, letterSpacing: "-0.02em" }}>Effectif</h2>
          <div style={{ fontSize: 13, color: "var(--text-2)", marginTop: 2 }}>
            {players.length} joueurs · {players.filter(p => p.is_starter).length} titulaires
          </div>
        </div>
        {swapMode && (
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ fontSize: 13, color: "var(--amber)" }}>
              Sélectionnez un joueur {selectedForSwap?.position} à permuter
            </span>
            <button className="btn-secondary" onClick={cancelSwap}
              style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <X size={14} /> Annuler
            </button>
          </div>
        )}
      </div>

      <div className="v-columns">
        <section className="v-panel">
          <div className="v-head"><h3>{userTeam.name}</h3>
            <div className="v-tabs">{["Forme","Contrats"].map((label,i) =>
              <button key={label} aria-pressed={contracts === !!i} onClick={() => setContracts(!!i)}>{label}</button>)}</div>
          </div>
          <SquadTable players={available} contracts={contracts} selected={active} onSelect={p => swapMode ? handleSwap(p) : setPicked(p.id)} onSwap={handleSwap}/>
        </section>
        {active && <aside className="v-panel">
          <div className="v-head"><Identity player={active}/><button className="v-link" onClick={() => setDetailPlayer(active)}>Fiche complète →</button></div>
          <div className="v-stack" style={{padding:18,gap:9}}>
            {Object.entries(ATTRIBUTE_LABELS).map(([key,label]) => {
              const value = active.attribute_profile?.attributes?.[key]?.value;
              return <div key={key} className="v-attribute"><span>{label}</span>
                {value != null ? <progress max={100} value={value}/> : <span/>}<b>{value ?? "—"}</b></div>;
            })}
          </div>
          {pool.length>0 && <><div className="v-head"><h3>Champions · {active.champion_pool_year}</h3></div>
            {pool.map(([name,stats]) => <div key={name} className="v-row"><b>{name}</b>
              <span className="v-sub">{stats.games} parties · {stats.winrate ?? "—"} % · {stats.kda ?? "—"} KDA</span></div>)}</>}
        </aside>}
      </div>
      {userTeam.academy_standings?.length > 0 && <details className="card" style={{padding:16}}>
        <summary>Ligue des réserves · simulation hebdomadaire</summary>
        {userTeam.academy_standings.map(row => <p key={row.club}>{row.club} · {row.wins} V · {row.games-row.wins} D</p>)}
      </details>}
      {players.some(p => p.academy && !p.is_starter) && <section className="card" style={{ padding: 16 }}>
        <h3>Académie</h3>
        {loanError && <p role="alert">{loanError}</p>}
        <p>Développement hebdomadaire · Une titularisation marque la promotion en équipe première.</p>
        {players.filter(p => p.academy && !p.is_starter).map(p => <div key={p.id} style={{ marginTop: 10 }}>
          {p.position} · {p.name} · {(p.training_progress || 0).toFixed(2)} point(s) de progression
          <button type="button" className="btn-secondary" style={{ marginLeft: 12 }}
            disabled={busy || !!p.development_loan || !players.some(q => q.position === p.position && q.is_starter)}
            onClick={() => onSwapPlayers(p.id, players.find(q => q.position === p.position && q.is_starter).id)}>
            Promouvoir et titulariser
          </button>
          {p.reserve_stats && <span> · Réserve · K/D/A cumulé {p.reserve_stats.kills}/{p.reserve_stats.deaths}/{p.reserve_stats.assists} · </span>}
          {p.development_loan ? <span> En prêt · {p.development_loan.club} · {p.development_loan.wins || 0} V sur {p.development_loan.games || 0} matchs · {p.development_loan.weeks} semaines · Retour aux playoffs</span>
            : phase === "regular" && p.promised_role !== "starter" && <button className="btn-secondary" disabled={busy}
              onClick={() => loan(p)}>Prêt de développement · +0,15/semaine</button>}
        </div>)}
      </section>}


      <AnimatePresence>
        {detailPlayer && (
          <PlayerDetailModal
            player={detailPlayer}
            onClose={() => setDetailPlayer(null)}
            actions={
              <button className="btn-secondary" style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
                onClick={() => { handleSwap(detailPlayer); setDetailPlayer(null); }}>
                <ArrowsClockwise size={15} />
                Proposer un swap
              </button>
            }
          />
        )}
      </AnimatePresence>
    </div>
  );
};

export default RosterPage;
