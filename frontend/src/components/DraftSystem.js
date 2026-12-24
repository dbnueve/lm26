import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { X, Shield } from "@phosphor-icons/react";
import { API_CLIENT } from "../shared";
import { _ddVersion, toDDragonKey } from "./ddHelpers";
import "./DraftFullscreen.css";

// Draft System Component
/**
 * DraftSystem — utilisable en solo ET en multijoueur.
 *
 * Mode solo (défaut) : appelle /draft/start, /draft/suggest, /draft/action.
 * Mode MP : passer onMpAction(champion, actionType) → gère l'action côté MP.
 *           passer mpDraftState → état extérieur (mis à jour par WS).
 *           passer mpMyTurn (bool) → indique si c'est notre tour.
 *           passer mpLabel → label affiché dans le header.
 */
const DraftSystem = ({ champions: initialChampions, matchId, onComplete, onCancel, onMpAction, mpDraftState, mpMyTurn, mpLabel, mpSessionId, mpMatchId, mpToken }) => {
  const [draftState, setDraftState] = useState(null);
  const [selectedChampion, setSelectedChampion] = useState(null);
  const [selectedPosition, setSelectedPosition] = useState(null);
  const [search,setSearch] = useState("");
  const [posFilter, setPosFilter] = useState("ALL");
  const champions = draftState?.champions_by_position ?? initialChampions;
  const ddVersion = draftState?.dd_version ?? mpDraftState?.dd_version ?? _ddVersion;
  const [prevSplitStats, setPrevSplitStats] = useState({});  // {champName: {pick_rate, ban_rate, win_rate}}
  const [apiSuggestions, setApiSuggestions] = useState([]);
  const [starting, setStarting] = useState(false);
  const completeTimeoutRef = useRef(null);
  const mountedRef = useRef(true);
  const mpCompletedRef = useRef(false);

  // Mode MP : détecter fin de draft via mpDraftState.completed
  useEffect(() => {
    if (!onMpAction || !mpDraftState?.completed || mpCompletedRef.current) return;
    mpCompletedRef.current = true;
    completeTimeoutRef.current = setTimeout(() => {
      if (mountedRef.current && onComplete) onComplete(mpDraftState);
    }, 1200);
  }, [onMpAction, mpDraftState, onComplete]);

  useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();
    // Load last split's champion stats for overlay
    API_CLIENT.get("/stats/champions", { params: { split: "last" }, signal: controller.signal })
      .then(r => {
        if (!mountedRef.current) return;
        const map = {};
        (r.data.champions || []).forEach(c => { map[c.name] = c; });
        setPrevSplitStats(map);
      }).catch(() => {});
    return () => {
      mountedRef.current = false;
      controller.abort();
      if (completeTimeoutRef.current) clearTimeout(completeTimeoutRef.current);
    };
  }, []);

  const fetchSuggestions = useCallback(async () => {
    try {
      // Unified path — MP sessions are routed via API_CLIENT's session_id
      // interceptor; solo mode uses the default GAME_STATE. Same endpoint either way.
      const res = await API_CLIENT.get("/draft/suggest");
      if (res.data.action && res.data.action !== "enemy_turn") {
        setApiSuggestions(res.data.suggestions || []);
      } else {
        setApiSuggestions([]);
      }
    } catch {
      setApiSuggestions([]);
    }
  }, []);

  const startDraft = useCallback(async () => {
    if (onMpAction) return;
    setStarting(true);
    setSelectedChampion(null);
    setSelectedPosition(null);
    setApiSuggestions([]);
    try {
      const response = await API_CLIENT.post("/draft/start", { match_id: matchId });
      setDraftState(response.data);
      if (response.data.current_turn === "user") await fetchSuggestions();
    } catch (e) {
      console.error("Error starting draft:", e);
    } finally {
      setStarting(false);
    }
  }, [matchId, onMpAction, fetchSuggestions]);

  useEffect(() => {
    startDraft();
  }, [startDraft]);

  // MP mode — refresh suggestions whenever it's our turn (triggered by WS step change).
  useEffect(() => {
    if (!onMpAction) return;
    if (mpMyTurn) {
      fetchSuggestions();
    } else {
      setApiSuggestions([]);
    }
  }, [onMpAction, mpMyTurn, mpDraftState?.step, fetchSuggestions]);

  const performAction = async (action, champion, position = null) => {
    // Mode MP : délègue à onMpAction, l'état arrive par WS
    if (onMpAction) {
      setSelectedChampion(null);
      setSelectedPosition(null);
      await onMpAction(champion, action, position);
      return;
    }
    try {
      const response = await API_CLIENT.post("/draft/action", {
        action,
        champion,
        position
      });
      setDraftState(response.data);
      setSelectedChampion(null);
      setSelectedPosition(null);

      if (response.data.phase !== "complete" && response.data.current_turn === "user") {
        fetchSuggestions();
      }
    } catch (e) {
      console.error("Error in draft:", e);
    }
  };

  // Build deduplicated champion list (champions can appear in multiple positions)
  // When "ALL" filter: one card per champion (highest picks wins). When position filter: all for that position.
  const allChampionsDeduped = useMemo(() => {
    const seen = new Map();
    for (const [pos, champs] of Object.entries(champions)) {
      for (const c of (Array.isArray(champs) ? champs : [])) {
        const entry = typeof c === "string"
          ? { name: c, position: pos, picks: 0, bans: 0, winrate: 0, tier: "C" }
          : { ...c, position: pos };
        const existing = seen.get(entry.name);
        if (!existing || entry.picks > existing.picks ||
            (entry.picks === existing.picks && entry.role_games > existing.role_games)) {
          seen.set(entry.name, entry);
        }
      }
    }
    return Array.from(seen.values());
  }, [champions]);

  const isUnavailable = (champion) => {
    if (!normalizedDraftState) return false;
    if (normalizedDraftState.banned_champions.includes(champion)) return true;
    if (normalizedDraftState.user_picked_champions.includes(champion)) return true;
    if (normalizedDraftState.enemy_picked_champions.includes(champion)) return true;
    return false;
  };

  const isFearless = (champion) => {
    if (!normalizedDraftState?.fearless_excluded) return false;
    return normalizedDraftState.fearless_excluded.includes(champion);
  };

  // En mode MP, l'état vient de mpDraftState (WS) ; en solo, de l'état local
  const activeDraftState = onMpAction ? mpDraftState : draftState;

  // Convertir mpDraftState (format MP) vers le format solo attendu par le rendu
  const normalizedDraftState = (() => {
    if (!onMpAction) return activeDraftState;
    if (!mpDraftState) return null;
    // mpDraftState a : bans[1/2], picks[1/2], sequence, step, completed
    // On détermine notre side à partir de mpMyTurn et sequence
    const seq = mpDraftState.sequence || [];
    const step = mpDraftState.step || 0;
    const currentAction = step < seq.length ? seq[step] : null;
    const isBan = currentAction?.[0] === "ban";
    // Reconstituer un état compatible avec le rendu solo
    // user = notre équipe, enemy = adversaire
    const myKey = mpDraftState._mySide || 1;
    const oppKey = myKey === 1 ? 2 : 1;
    const bansMe = mpDraftState.bans?.[myKey] || mpDraftState.bans?.[String(myKey)] || [];
    const bansOpp = mpDraftState.bans?.[oppKey] || mpDraftState.bans?.[String(oppKey)] || [];
    // Backend returns picks already as [{champion, position}, …]. Do NOT re-wrap
    // (le re-wrap produisait {champion: {champion, position}} et cassait les
    // checks de duplication côté client dès le premier pick).
    const toPick = (raw) => (typeof raw === "string" ? { champion: raw } : { ...raw });
    const picksMe = (mpDraftState.picks?.[myKey] || mpDraftState.picks?.[String(myKey)] || []).map(toPick);
    const picksOpp = (mpDraftState.picks?.[oppKey] || mpDraftState.picks?.[String(oppKey)] || []).map(toPick);
    return {
      phase: mpDraftState.completed ? "complete" : (isBan ? "ban_phase" : "pick_phase"),
      step,
      current_turn: mpMyTurn ? "user" : "enemy",
      user_bans: bansMe,
      enemy_bans: bansOpp,
      user_picks: picksMe,
      enemy_picks: picksOpp,
      banned_champions: [...bansMe, ...bansOpp],
      user_picked_champions: picksMe.map(p => p.champion),
      enemy_picked_champions: picksOpp.map(p => p.champion),
      fearless_excluded: mpDraftState.fearless_excluded || [],
      user_side: myKey === 1 ? "blue" : "red",
    };
  })();

  const currentPhase = normalizedDraftState?.phase || "loading";
  const isBanPhase = currentPhase.includes("ban");
  const userSide = normalizedDraftState?.user_side;
  const patchLabel = draftState?.patch_label ?? mpDraftState?.patch_label;
  const filledPositions = new Set((normalizedDraftState?.user_picks || []).map(pick => pick.position));
  const openPositions = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"].filter(position => !filledPositions.has(position));
  const canConfirm = isBanPhase || openPositions.includes(selectedPosition);

  const tierColor = (tier) => {
    switch(tier) {
      case "S": return "#FF4655";
      case "A": return "#FFB800";
      case "B": return "#4FC3F7";
      case "C": return "#666";
      default: return "#666";
    }
  };

  const tierOrder = { "S": 0, "A": 1, "B": 2, "C": 3 };

  const suggestions = apiSuggestions;
  const matchPlan = draftState?.match_plan || mpDraftState?.match_plan;

  const filteredChampions = useMemo(() => {
    let list;
    if (posFilter === "ALL") {
      list = allChampionsDeduped;
    } else {
      list = (Array.isArray(champions[posFilter]) ? champions[posFilter] : []).map(c =>
        typeof c === "string"
          ? { name: c, position: posFilter, picks: 0, bans: 0, winrate: 0, tier: "C" }
          : { ...c, position: posFilter }
      );
    }
    return [...list].sort((a, b) => (tierOrder[a.tier] ?? 4) - (tierOrder[b.tier] ?? 4));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allChampionsDeduped, champions, posFilter]);

  const simplify = value => value.toLowerCase().replace(/[^a-z0-9]/g,"");
  const visibleChampions = filteredChampions.filter(c => simplify(c.name).includes(simplify(search)));

  return createPortal(
    <motion.div
      className="modal-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <div className="draft-fullscreen" role="dialog" aria-modal="true" aria-label="Draft">
        {/* Header */}
        <div className="draft-fullscreen-header">
          <div>
            <h2 className="font-heading" style={{ fontSize: 28, marginBottom: 4 }}>
              {mpLabel || `Phase de Draft - ${isBanPhase ? "BANS" : "PICKS"}`}
            </h2>
            <div style={{ fontSize: 12, color: "var(--text-2)" }}>
              Tour {Math.min(20, (normalizedDraftState?.step ?? 0) + 1)}/20 —{" "}
              <span style={{ color: normalizedDraftState?.current_turn === "user" ? "var(--accent)" : "var(--danger)", fontWeight: 600 }}>
                {normalizedDraftState?.phase === "complete" ? "Draft terminée" : normalizedDraftState?.current_turn === "user" ? "Votre tour" : "Tour adversaire"}
              </span>
              {userSide && <span> · Côté {userSide === "blue" ? "bleu" : "rouge"}</span>}
            </div>
            <progress max={20} aria-label="Progression de la draft" style={{width:"100%",accentColor:"var(--accent)",height:7}}
                value={normalizedDraftState?.phase==="complete" ? 20 : normalizedDraftState?.step ?? 0}/>
              {patchLabel && <div className="draft-grid-context">Patch {patchLabel}</div>}
          </div>
          <div className="draft-fullscreen-actions">
            {!onMpAction && draftState?.phase === "complete" && (
              <button className="btn btn-primary" onClick={() => onComplete(draftState)}>Valider les postes</button>
            )}
            {selectedChampion && !isBanPhase && (
              <select aria-label="Rôle du champion" value={canConfirm ? selectedPosition : ""} onChange={event => setSelectedPosition(event.target.value)}>
                <option value="">Choisir un rôle</option>
                {openPositions.map(position => <option key={position} value={position}>{position}</option>)}
              </select>
            )}
            {selectedChampion && (
              <button
                className="btn-primary"
                onClick={() => performAction(isBanPhase ? "ban" : "pick", selectedChampion, selectedPosition)}
                disabled={starting || !canConfirm || normalizedDraftState?.current_turn !== "user"}
                data-testid="confirm-draft-action"
                style={{
                  padding: "12px 24px",
                  opacity: normalizedDraftState?.current_turn === "user" ? 1 : 0.5,
                  cursor: normalizedDraftState?.current_turn === "user" ? "pointer" : "not-allowed",
                }}
                title={normalizedDraftState?.current_turn === "user" ? "" : "Ce n'est pas votre tour"}
              >
                {isBanPhase ? "Bannir" : "Pick"} {selectedChampion}
              </button>
            )}
            {onCancel && (
              <button
                onClick={onCancel}
                className="btn-secondary"
                style={{ padding: "12px 16px" }}
              >
                <X size={20} /> Fermer
              </button>
            )}
          </div>
        </div>

        {/* Main Draft Area */}
        <div className="draft-fullscreen-body">
          {/* Your Team */}
          <div className="draft-fullscreen-team draft-fullscreen-user">
            <h3 style={{ color: "var(--accent)", marginBottom: 12, fontSize: 14 }}>VOTRE EQUIPE</h3>
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 11, color: "var(--text-2)", marginBottom: 6 }}>BANS</div>
              {[0, 1, 2, 3, 4].map(i => {
                const name = normalizedDraftState?.user_bans[i];
                return (
                  <div key={i} style={{
                    background: name ? "rgba(255,51,102,0.2)" : "var(--surface-1)",
                    border: "1px solid " + (name ? "var(--danger)" : "var(--border)"),
                    padding: "4px 8px", marginBottom: 4, borderRadius: 2,
                    fontSize: 12, display: "flex", alignItems: "center", gap: 6
                  }}>
                    {name && <img loading="lazy" src={`https://ddragon.leagueoflegends.com/cdn/${ddVersion}/img/champion/${toDDragonKey(name)}.png`} alt={name} style={{ width: 24, height: 24, borderRadius: 2 }} onError={e => { e.currentTarget.style.display = "none"; }} />}
                    {name || "-"}
                  </div>

                );
              })}
            </div>
            <div>
              <div style={{ fontSize: 11, color: "var(--text-2)", marginBottom: 6 }}>PICKS</div>
              {[0, 1, 2, 3, 4].map(i => {
                const pick = normalizedDraftState?.user_picks[i];
                const name = pick?.champion;
                return (
                  <div key={i} style={{
                    background: name ? "rgba(10,132,255,0.2)" : "var(--surface-1)",
                    border: "1px solid " + (name ? "var(--accent)" : "var(--border)"),
                    padding: "4px 8px", marginBottom: 4, borderRadius: 2,
                    fontSize: 12, display: "flex", alignItems: "center", gap: 6
                  }}>
                    {name && <img loading="lazy" src={`https://ddragon.leagueoflegends.com/cdn/${ddVersion}/img/champion/${toDDragonKey(name)}.png`} alt={name} style={{ width: 24, height: 24, borderRadius: 2 }} onError={e => { e.currentTarget.style.display = "none"; }} />}
                    {name || "-"}
                    {pick && !onMpAction && draftState?.phase === "complete" && (
                      <select aria-label={"Poste de " + name} style={{ marginLeft: "auto", maxWidth: 95 }}
                        value={pick.position} onChange={event => {
                          const target = event.target.value;
                          setDraftState(prev => ({ ...prev, user_picks: prev.user_picks.map(p => ({
                            ...p, position: p.position === target ? pick.position : p.position === pick.position ? target : p.position
                          })) }));
                        }}>
                        {draftState.user_picks.map(p => <option key={p.position}>{p.position}</option>)}
                      </select>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Champion Grid */}
          <div className="draft-fullscreen-choices">
            <div style={{ marginBottom: 12, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <input type="search" aria-label="Rechercher un champion" placeholder="Champion…" value={search}
                onChange={e => setSearch(e.target.value)} style={{width:138,padding:"5px 9px"}}/>
              {["ALL"].concat(Object.keys(champions)).map(pos => (
                <button
                  key={pos}
                  className={posFilter === pos ? "btn-primary" : "btn-secondary"}
                  onClick={() => setPosFilter(pos)}
                  style={{ padding: "4px 10px", fontSize: 11 }}
                >
                  {pos === "UNASSIGNED" ? "Rôle non observé" : pos}
                </button>
              ))}
              <div style={{ marginLeft: "auto", display: "flex", gap: 8, fontSize: 10 }}>
                <span style={{ color: "#FF4655" }}>S-Tier</span>
                <span style={{ color: "#FFB800" }}>A-Tier</span>
                <span style={{ color: "#4FC3F7" }}>B-Tier</span>
                <span style={{ color: "#666" }}>C-Tier</span>
              </div>
            </div>
            {matchPlan && (() => {
              const blocked = new Set([...(normalizedDraftState?.banned_champions || []), ...(normalizedDraftState?.user_picked_champions || []),
                ...(normalizedDraftState?.enemy_picked_champions || []),
                ...(draftState?.fearless_excluded || mpDraftState?.fearless_excluded || [])]);
              const plans = isBanPhase ? matchPlan.bans : [...matchPlan.training, ...(matchPlan.alternatives || [])]
                .filter(pick => openPositions.includes(pick.role)).map(pick => pick.champion);
              const options = [...new Set(plans)].filter(name => !blocked.has(name) && allChampionsDeduped.some(champ => champ.name === name));
              return options.length > 0 && <p className="card" style={{ padding: 10, marginBottom: 8 }}>
                {isBanPhase ? "Bans repérés pendant la préparation" : "Champions préparés"} · {options.join(", ")}
              </p>;
            })()}
            {suggestions.length > 0 && normalizedDraftState?.current_turn === "user" && (
              <div style={{ marginBottom: 10, padding: "8px 10px", background: "rgba(255,184,0,0.06)", border: "1px solid rgba(255,184,0,0.22)", borderRadius: 4 }}>
                <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, color: "var(--amber)", marginBottom: 6 }}>
                  {isBanPhase ? "⚡ À bannir" : "✦ Meilleurs picks"}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {suggestions.map((s, i) => {
                    const name = s.champion;
                    const pos = s.position || null;
                    const ddKey = toDDragonKey(name);
                    const isSelected = selectedChampion === name;
                    const meta = allChampionsDeduped.find(c => c.name === name) || {};
                    return (
                      <div
                        key={name + i}
                        role="button" tabIndex={0} aria-pressed={isSelected}
                        onKeyDown={activateOnKey}
                        onClick={() => { setSelectedChampion(name); setSelectedPosition(pos); }}
                        title={s.reason}
                        style={{
                          display: "flex", alignItems: "center", gap: 6,
                          padding: "5px 8px 5px 4px",
                          background: isSelected ? "rgba(255,184,0,0.18)" : "var(--surface-1)",
                          border: "1px solid " + (isSelected ? "var(--amber)" : i === 0 ? "rgba(255,184,0,0.5)" : "var(--border)"),
                          borderRadius: 3, cursor: "pointer",
                          transition: "all 0.12s ease",
                          minWidth: 110
                        }}
                      >
                        <img
                          src={`https://ddragon.leagueoflegends.com/cdn/${ddVersion}/img/champion/${ddKey}.png`}
                          alt={name}
                          onError={e => { e.currentTarget.style.display = "none"; }}
                          style={{ width: 30, height: 30, borderRadius: 2, objectFit: "cover", flexShrink: 0 }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, lineHeight: 1.2, whiteSpace: "nowrap" }}>{name}</div>
                          <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                            {pos && <span style={{ fontSize: 9, color: "var(--text-2)" }}>{pos}</span>}
                            <span style={{ fontSize: 9, fontWeight: 800, color: tierColor(meta.tier || "C") }}>{meta.tier || ""}</span>
                          </div>
                          {s.reason && (
                            <div style={{ fontSize: 8, color: "var(--text-2)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 90 }}>
                              {s.reason}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="draft-fullscreen-champions">
              {visibleChampions.map(champ => {
                const ddKey = champ.riot_id || toDDragonKey(champ.name);
                const imgUrl = `https://ddragon.leagueoflegends.com/cdn/${ddVersion}/img/champion/${ddKey}.png`;
                const unavailable = isUnavailable(champ.name);
                const fearless  = isFearless(champ.name);
                const blocked   = unavailable || fearless;
                const selected  = selectedChampion === champ.name;
                const prev = prevSplitStats[champ.name];
                return (
                  <div
                    key={champ.name}
                    role="button" tabIndex={blocked ? -1 : 0} aria-disabled={blocked}
                    aria-pressed={selected} onKeyDown={activateOnKey}
                    onClick={() => { if (!blocked) { setSelectedChampion(champ.name); setSelectedPosition(champ.position || null); } }}
                    data-testid={"champion-" + champ.name.replace(/'/g, "")}
                    style={{
                      background: selected   ? "rgba(255,184,0,0.2)"  :
                                  fearless   ? "rgba(255,140,0,0.08)" :
                                  unavailable? "rgba(255,51,102,0.1)" : "var(--surface-2)",
                      border: "2px solid " + (selected    ? "var(--amber)" :
                                              fearless    ? "#FF8C00" :
                                              unavailable ? "var(--danger)" : "var(--border)"),
                      padding: "6px 4px",
                      textAlign: "center",
                      cursor: blocked ? "not-allowed" : "pointer",
                      opacity: blocked ? 0.4 : 1,
                      borderRadius: 2,
                      transition: "all 0.15s ease",
                      borderTop: "3px solid " + tierColor(champ.tier),
                      position: "relative"
                    }}
                  >
                    <div style={{
                      position: "absolute", top: 2, right: 4,
                      fontSize: 8, fontWeight: 800,
                      color: tierColor(champ.tier)
                    }}>
                      {champ.tier}
                    </div>
                    {fearless && (
                      <div style={{
                        position: "absolute", top: 2, left: 3,
                        fontSize: 7, fontWeight: 800, color: "#FF8C00",
                        background: "rgba(0,0,0,0.7)", padding: "1px 3px", borderRadius: 2,
                        letterSpacing: 0.5,
                      }}>
                        FS
                      </div>
                    )}
                    <img
                      src={imgUrl}
                      alt={champ.name}
                      loading="lazy"
                      onError={e => { e.currentTarget.style.display = "none"; e.currentTarget.nextSibling.style.display = "block"; }}
                      style={{ width: "min(64px, 100%)", aspectRatio: "1", objectFit: "cover", borderRadius: 7, display: "block", margin: "0 auto 2px" }}
                    />
                    <Shield size={18} style={{ marginBottom: 2, color: tierColor(champ.tier), display: "none" }} />
                    <div style={{ fontSize: 10, fontWeight: 600, lineHeight: 1.2 }}>{champ.name}</div>
                    <div style={{ fontSize: 9, color: "var(--text-2)" }}>{champ.position}</div>
                    {prev ? (
                      <div style={{ fontSize: 8, marginTop: 2 }}>
                        <div style={{ display: "flex", justifyContent: "center", gap: 4 }}>
                          <span style={{ color: prev.win_rate >= 55 ? "var(--success)" : prev.win_rate <= 45 ? "var(--danger)" : "var(--text-1)", fontWeight: 700 }}>
                            {prev.win_rate}%WR
                          </span>
                        </div>
                        <div style={{ display: "flex", justifyContent: "center", gap: 4, color: "var(--text-2)" }}>
                          <span>{prev.pick_rate}%P</span>
                          <span>{prev.ban_rate}%B</span>
                        </div>
                      </div>
                    ) : (
                      <div style={{ fontSize: 8, marginTop: 2, display: "flex", justifyContent: "center", gap: 6 }}>
                        <span style={{ color: champ.winrate >= 50 ? "var(--success)" : "var(--danger)" }}>
                          {champ.picks ? `${champ.winrate.toFixed(0)}%` : "—"}
                        </span>
                        <span style={{ color: "var(--text-2)" }}>
                          {champ.picks || 0}P/{champ.bans || 0}B
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          {!visibleChampions.length && <p role="status">Aucun champion avec ces filtres.</p>}
          </div>

          {/* Enemy Team */}
          <div className="draft-fullscreen-team draft-fullscreen-enemy">
            <h3 style={{ color: "var(--danger)", marginBottom: 12, fontSize: 14 }}>ADVERSAIRE</h3>
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 11, color: "var(--text-2)", marginBottom: 6 }}>BANS</div>
              {[0, 1, 2, 3, 4].map(i => {
                const name = normalizedDraftState?.enemy_bans[i];
                return (
                  <div key={i} style={{
                    background: name ? "rgba(255,51,102,0.2)" : "var(--surface-1)",
                    border: "1px solid " + (name ? "var(--danger)" : "var(--border)"),
                    padding: "4px 8px", marginBottom: 4, borderRadius: 2,
                    fontSize: 12, display: "flex", alignItems: "center", gap: 6
                  }}>
                    {name && <img loading="lazy" src={`https://ddragon.leagueoflegends.com/cdn/${ddVersion}/img/champion/${toDDragonKey(name)}.png`} alt={name} style={{ width: 24, height: 24, borderRadius: 2 }} onError={e => { e.currentTarget.style.display = "none"; }} />}
                    {name || "-"}
                  </div>
                );
              })}
            </div>
            <div>
              <div style={{ fontSize: 11, color: "var(--text-2)", marginBottom: 6 }}>PICKS</div>
              {[0, 1, 2, 3, 4].map(i => {
                const pick = normalizedDraftState?.enemy_picks[i];
                const name = pick?.champion;
                return (
                  <div key={i} style={{
                    background: name ? "rgba(10,132,255,0.2)" : "var(--surface-1)",
                    border: "1px solid " + (name ? "var(--accent)" : "var(--border)"),
                    padding: "4px 8px", marginBottom: 4, borderRadius: 2,
                    fontSize: 12, display: "flex", alignItems: "center", gap: 6
                  }}>
                    {name && <img loading="lazy" src={`https://ddragon.leagueoflegends.com/cdn/${ddVersion}/img/champion/${toDDragonKey(name)}.png`} alt={name} style={{ width: 24, height: 24, borderRadius: 2 }} onError={e => { e.currentTarget.style.display = "none"; }} />}
                    {name || "-"}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </motion.div>,
    document.body
  );
};

function activateOnKey(event) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    event.currentTarget.click();
  }
}

export default DraftSystem;
