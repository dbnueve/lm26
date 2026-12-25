import React, { useState, useRef, useEffect } from "react";
import { motion } from "framer-motion";
import { Lightning, GameController, Sword } from "@phosphor-icons/react";
import { API_CLIENT } from "../shared";
import TeamLogo from "./TeamLogo";
import MatchTimeline from "./MatchTimeline";
import MatchResultScoreboard from "./MatchResultScoreboard";

// Match Simulation Component
const MatchSimulation = ({ match, userTeam, teams, onClose, onStartDraft, draftCompleted, draftState, onSimulate, mpActive = false, mpPlayers = [], mpReady }) => {
  const [phase, setPhase] = useState(draftCompleted ? "ready" : "pre");
  const [matchResult, setMatchResult] = useState(null);
  const [simError, setSimError] = useState(null);
  const [simulating, setSimulating] = useState(false);
  const [pvpReadying, setPvpReadying] = useState(false);
  const [pvpVoted, setPvpVoted] = useState(false);
  const simLockRef = useRef(false);
  const timeoutRef = useRef(null);
  const mountedRef = useRef(true);

  // In PvP, only side 1 (team1 / blue) actually posts /match/simulate.
  // Side 2 waits for the peer-triggered state_changed event → the updated
  // match prop carries match_details → we flip to the timeline phase.
  const isSide1 = mpActive && match.team1 === userTeam.id;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  // Side-2 reconciliation: when side 1 has posted /match/simulate, the WS
  // state_changed broadcast triggers App.js → loadGameData → the updated
  // match prop now carries `match_details`. Flip the UI into the timeline.
  useEffect(() => {
    if (!match?.match_details) return;
    if (phase === "timeline" || phase === "result") return;
    setMatchResult({
      match_details: match.match_details,
      score1: match.score1,
      score2: match.score2,
      winner: match.winner,
      team1: match.team1,
      team2: match.team2,
    });
    setPhase("timeline");
  }, [match, phase]);

  const opponent = match.team1 === userTeam.id ? match.team2 : match.team1;
  const opponentTeam = teams.find(t => t.id === opponent);
  const isTeam1 = match.team1 === userTeam.id;

  // PvP = both sides of the match are taken by human players inside the
  // current MP session. In that case we replace "Simulation Rapide" +
  // "Phase de Draft" with a single "Prêt à jouer" vote — the draft opens
  // automatically on both peers once every human has confirmed.
  const humanTeams = new Set(
    (mpPlayers || [])
      .filter(p => p && p.team_id)
      .map(p => p.team_id)
  );
  const isPvp = mpActive && humanTeams.has(match.team1) && humanTeams.has(match.team2);
  const opponentUsername = (mpPlayers || []).find(p => p?.team_id === opponent)?.username;

  const handlePvpReady = async () => {
    if (!mpReady || pvpReadying || pvpVoted) return;
    setPvpReadying(true);
    try {
      const res = await mpReady(`match:${match.id}`);
      setPvpVoted(true);
      // If the gate fires immediately (last player to vote), App.js receives
      // the state_changed event and opens DraftSystem; nothing else to do.
      // Otherwise we stay in "pre" with the "En attente..." UI.
      if (res?.fired) {
        // no-op — state_changed listener in App.js will open the draft
      }
    } catch (e) {
      setSimError(e.response?.data?.detail || "Vote impossible. Vérifie la connexion et réessaie.");
    } finally {
      setPvpReadying(false);
    }
  };

  const startMatch = async () => {
    if (simLockRef.current) return;
    simLockRef.current = true;
    setSimulating(true);
    setSimError(null);
    setPhase("playing");

    const userDraft = draftState ? {
      picks: draftState.user_picks || [],
      bans: draftState.user_bans || [],
      enemy_picks: draftState.enemy_picks || [],
      enemy_bans: draftState.enemy_bans || [],
    } : null;

    try {
      // onSimulate (used by MP) returns the same shape as /match/simulate.
      // In solo mode we fall back to the direct endpoint.
      const data = onSimulate
        ? await onSimulate(userDraft)
        : (await API_CLIENT.post("/match/simulate", {
            match_id: match.id,
            user_draft: userDraft,
          }, { timeout: 15000 })).data;
      timeoutRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        setMatchResult(data);
        setPhase("timeline");
        setSimulating(false);
        simLockRef.current = false;
      }, 2500);
    } catch (e) {
      console.error("Error simulating match:", e);
      const msg = e.response?.data?.detail
        || (e.code === "ECONNABORTED" ? "Délai dépassé. Réessaye." : "Erreur de simulation. Réessaye.");
      if (!mountedRef.current) return;
      setSimError(msg);
      setPhase("pre");
      setSimulating(false);
      simLockRef.current = false;
    }
  };

  return (
    <motion.div className="modal-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <motion.div
        className={phase === "timeline" ? "match-screen-full" : undefined}
        style={phase !== "timeline" ? {
          background: "var(--bg)", width: "95%", maxWidth: 1200,
          maxHeight: "90vh", overflow: "auto", borderRadius: 4,
        } : undefined}
        initial={{ scale: 0.9 }}
        animate={{ scale: 1 }}
      >
        {phase !== "timeline" && <div className="match-header">
          <div className="match-team">
            <div className="abbr" style={{ color: isTeam1 ? "var(--accent)" : "var(--text-1)" }}>
              <TeamLogo teamId={userTeam.id} abbr={userTeam.abbr} size={44} />
            </div>
            <div style={{ color: "var(--text-2)" }}>{userTeam.name}</div>
          </div>

          {phase === "result" && matchResult ? (
            <div className="match-score">
              <span className={matchResult.winner === userTeam.id ? "winner" : "loser"}>
                {isTeam1 ? matchResult.score1 : matchResult.score2}
              </span>
              <span style={{ color: "var(--text-2)" }}>-</span>
              <span className={matchResult.winner !== userTeam.id ? "winner" : "loser"}>
                {isTeam1 ? matchResult.score2 : matchResult.score1}
              </span>
            </div>
          ) : (
            <div className="match-vs">VS</div>
          )}

          <div className="match-team">
            <div className="abbr" style={{ color: !isTeam1 ? "var(--accent)" : "var(--text-1)" }}>
              <TeamLogo teamId={opponentTeam?.id} abbr={opponentTeam?.abbr || ""} size={44} />
            </div>
            <div style={{ color: "var(--text-2)" }}>{opponentTeam?.name}</div>
          </div>
        </div>}

        <div className={phase === "timeline" ? "match-screen-content" : undefined} style={{ padding: phase === "timeline" ? 0 : 24 }}>
          {isPvp && simError && <p role="alert">{simError}</p>}
          {phase === "pre" && !isPvp && (
            <div style={{ textAlign: "center" }}>
          <h3 className="v-title" style={{marginBottom:12}}>
            Avant-match
              </h3>
          <p className="v-sub" style={{marginBottom:18}}>
            {match.week && "Semaine "+match.week+" · "}
            {userTeam.wins} V / {userTeam.losses} D
            {opponentTeam?.wins != null && <> face à {opponentTeam.wins} V / {opponentTeam.losses} D</>}
          </p>
              {simError && (
                <div style={{
                  marginBottom: 16, padding: "10px 16px",
                  background: "rgba(255,51,102,0.1)", border: "1px solid var(--danger)",
                  borderRadius: 4, color: "var(--danger)", fontSize: 14,
                }}>
                  {simError}
                </div>
              )}
          <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap:"wrap" }}>
                <button className="btn-secondary" onClick={() => onStartDraft()} data-testid="start-draft-btn">
                  <Sword size={20} style={{ marginRight: 8 }} />
              Faire la draft
                </button>
                <button className="btn-primary" onClick={startMatch} disabled={simulating} data-testid="start-match-btn">
                  <GameController size={20} style={{ marginRight: 8 }} />
              Simuler avec draft automatique
                </button>
              </div>
            </div>
          )}

          {phase === "pre" && isPvp && (
            <div style={{ textAlign: "center" }}>
              <h3 className="font-heading" style={{ fontSize: 24, marginBottom: 12 }}>
                Match Joueur vs Joueur
              </h3>
              <p style={{ color: "var(--text-2)", marginBottom: 24 }}>
                {opponentUsername
                  ? <>Face à <strong>{opponentUsername}</strong>. La draft s'ouvrira dès que vous êtes tous les deux prêts.</>
                  : "La draft s'ouvrira dès que les deux joueurs sont prêts."}
              </p>
              <button
                className="btn-primary"
                onClick={handlePvpReady}
                disabled={pvpReadying || pvpVoted}
                data-testid="pvp-ready-btn"
                style={{ padding: "16px 32px", fontSize: 18 }}
              >
                <Sword size={22} style={{ marginRight: 8 }} />
                {pvpVoted ? "En attente de l'adversaire…" : pvpReadying ? "Envoi…" : "Prêt à jouer"}
              </button>
            </div>
          )}

          {phase === "ready" && (
            <div style={{ textAlign: "center" }}>
              <h3 className="font-heading" style={{ fontSize: 24, marginBottom: 12, color: "var(--success)" }}>
                Draft Terminée!
              </h3>
              <p style={{ color: "var(--text-2)", marginBottom: 24 }}>
                {isPvp && !isSide1
                  ? `En attente de ${opponentUsername || "l'adversaire"}…`
                  : "Les équipes sont prêtes. Lancez le match!"}
              </p>
              <button
                className="btn-primary"
                onClick={startMatch}
                disabled={simLockRef.current || (isPvp && !isSide1)}
                data-testid="launch-match-after-draft-btn"
                style={{
                  padding: "16px 32px", fontSize: 18,
                  opacity: (isPvp && !isSide1) ? 0.5 : 1,
                  cursor: (isPvp && !isSide1) ? "not-allowed" : "pointer",
                }}
                title={(isPvp && !isSide1) ? "Le joueur côté bleu (team1) lance le match" : ""}
              >
                <GameController size={24} style={{ marginRight: 8 }} />
                Lancer le Match
              </button>
            </div>
          )}

          {phase === "playing" && (
            <div style={{ textAlign: "center", padding: 60 }}>
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
              >
                <Lightning size={64} style={{ color: "var(--amber)" }} />
              </motion.div>
              <h3 className="font-heading" style={{ fontSize: 24, marginTop: 24 }}>Match en cours...</h3>
              <p style={{ color: "var(--text-2)", marginTop: 8 }}>
                Simulation des phases de jeu
              </p>
            </div>
          )}

          {phase === "timeline" && matchResult?.match_details && (
            <MatchTimeline
              phases={matchResult.match_details.phases || []}
              events={matchResult.match_details.events || []}
              goldTimeline={matchResult.match_details.gold_timeline || []}
              economyFrames={matchResult.match_details.economy_frames}
              waves={matchResult.match_details.waves}
              team1Abbr={isTeam1 ? userTeam.abbr : opponentTeam?.abbr}
              team2Abbr={isTeam1 ? opponentTeam?.abbr : userTeam.abbr}
              team1Id={isTeam1 ? userTeam.id : opponentTeam?.id}
              team2Id={isTeam1 ? opponentTeam?.id : userTeam.id}
              team1Stats={matchResult.match_details.team1_stats || []}
              team2Stats={matchResult.match_details.team2_stats || []}
              duration={matchResult.match_details.duration}
              onContinue={() => setPhase("result")}
            />
          )}

          {phase === "result" && matchResult?.match_details && (
            <MatchResultScoreboard
              matchResult={matchResult}
              userTeam={userTeam}
              opponentTeam={opponentTeam}
              isTeam1={isTeam1}
              teams={teams}
              onClose={onClose}
            />
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

export default MatchSimulation;
