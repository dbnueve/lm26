import React, { useState } from "react";
import { AnimatePresence } from "framer-motion";
import { X, ArrowsClockwise } from "@phosphor-icons/react";
import PlayerCard from "./PlayerCard";
import PlayerDetailModal from "./PlayerDetailModal";
import { API_CLIENT } from "../shared";

const POSITIONS = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];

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
              Sélectionnez un joueur {selectedForSwap?.position} à swapper
            </span>
            <button className="btn-secondary" onClick={cancelSwap}
              style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <X size={14} /> Annuler
            </button>
          </div>
        )}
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
      {/* Position sections */}
      {POSITIONS.map(pos => {
        const posPlayers = players.filter(p => p.position === pos && !p.development_loan);
        if (!posPlayers.length) return null;
        return (
          <div key={pos}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <span className={"pos-badge pos-" + pos}>{pos}</span>
              <div style={{ height: 1, flex: 1, background: "var(--border)" }} />
              <span style={{ fontSize: 12, color: "var(--text-2)" }}>{posPlayers.length} joueur{posPlayers.length > 1 ? "s" : ""}</span>
            </div>
            <div className="grid-2">
              {posPlayers.map(player => (
                <PlayerCard
                  key={player.id}
                  player={player}
                  showActions={true}
                  onSwap={handleSwap}
                  onSelect={setDetailPlayer}
                />
              ))}
            </div>
          </div>
        );
      })}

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
