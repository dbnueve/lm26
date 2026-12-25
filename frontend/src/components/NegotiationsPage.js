import React, { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, X, Coins, Lock, RocketLaunch, ArrowRight, Hourglass } from "@phosphor-icons/react";
import { API, API_CLIENT, PlayerImagesContext, toFlag, formatMoney, useSession } from "../shared";
import axios from "axios";
import PlayerDetailModal from "./PlayerDetailModal";

// Negotiations Page Component
const NegotiationsPage = ({ navigate, userTeam, teams, phase: phaseProp, onMakeOffer, onSeasonStart, onPendingResolved, mpReady, focusedOffer }) => {
  const mp = useSession();
  const mpActive = Boolean(mp?.sid && mp?.token);
  const playerImages = React.useContext(PlayerImagesContext);
  const [area,setArea] = useState("Tout");
  const [availablePlayers, setAvailablePlayers] = useState([]);
  const [loadingPlayers, setLoadingPlayers] = useState(true);
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [offerAmount, setOfferAmount] = useState(0);
  const [offerSalary, setOfferSalary] = useState(0);
  const [sendingOffer, setSendingOffer] = useState(false);
  const [pendingError, setPendingError] = useState("");
  const [marketStatus, setMarketStatus] = useState("");
  const [simulatingOffers, setSimulatingOffers] = useState(false);
  const [contractYears, setContractYears] = useState(2);
  const [rosterRole, setRosterRole] = useState("starter");
  const [listIncumbent, setListIncumbent] = useState(false);
  const [listedPlayerId, setListedPlayerId] = useState("");
  const [askingPrice, setAskingPrice] = useState("");
  const [destinationClub, setDestinationClub] = useState("");
  const [listingBusy, setListingBusy] = useState(false);
  const [marketBudget, setMarketBudget] = useState(null);
  const [availabilityFilter, setAvailabilityFilter] = useState("all");
  const [playerSearch, setPlayerSearch] = useState("");
  const [visiblePlayers, setVisiblePlayers] = useState(20);
  const [negotiationResult, setNegotiationResult] = useState(null);
  const [positionFilter, setPositionFilter] = useState("ALL");
  const [startingSeasonLoading, setStartingSeasonLoading] = useState(false);
  const [aiTransfers, setAiTransfers] = useState(null);
  const [pendingTab, setPendingTab] = useState("incoming");
  const [pending, setPending] = useState({ incoming: [], outgoing: [] });
  const focusedRow = React.useCallback(element => {
    if (element) {
      element.scrollIntoView?.({ block: "nearest" });
      element.focus({ preventScroll: true });
    }
  }, []);
  const [counterDrafts, setCounterDrafts] = useState({});
  const [mpSessionInfo, setMpSessionInfo] = useState(null); // { players, ready, ... }

  const loadMpSession = React.useCallback(() => {
    if (!mpActive) return;
    axios.get(`${API}/mp2/${mp.sid}/info`, { params: { token: mp.token } })
      .then(res => setMpSessionInfo(res.data))
      .catch(() => {});
  }, [mpActive, mp?.sid, mp?.token]);

  const loadPending = React.useCallback(() => {
    API_CLIENT.get("/negotiations/pending")
      .then(res => setPending(res.data || { incoming: [], outgoing: [] }))
      .catch(() => {});
    API_CLIENT.get("/negotiations/budget").then(res => setMarketBudget(res.data)).catch(() => {});
  }, []);

  const loadMarket = React.useCallback(() => API_CLIENT.get("/negotiations/available")
    .then(res => setAvailablePlayers(res.data)), []);

  // Use phase from parent (App.js) — no redundant GET /game/state needed
  const phase = phaseProp || "regular";
  const loadingPhase = false;

  useEffect(() => {
    if (phase !== "preseason") return;
    setLoadingPlayers(true);
    loadMarket()
      .catch(() => {})
      .finally(() => setLoadingPlayers(false));
    loadPending();
    loadMpSession();
  }, [phase, loadMarket, loadPending, loadMpSession]);

  // Poll MP session info + pending offers during preseason so players see
  // each other's ready votes and incoming offers without a manual refresh.
  useEffect(() => {
    if (phase !== "preseason" || !mpActive) return undefined;
    const id = setInterval(() => {
      loadMpSession();
      loadPending();
    }, 4000);
    return () => clearInterval(id);
  }, [phase, mpActive, loadMpSession, loadPending]);

  const refreshAfterMutation = async () => {
    loadPending();
    await loadMarket().catch(() => {});
    if (onPendingResolved) await onPendingResolved();
  };

  const handleAcceptPending = async (negId) => {
    setPendingError("");
    try {
      await API_CLIENT.post(`/negotiations/${negId}/accept`);
      await refreshAfterMutation();
    } catch (e) {
      setPendingError(e.response?.data?.detail || "Impossible d’accepter cette offre.");
      loadPending();
    }
  };

  const simulateOffers = async () => {
    setSimulatingOffers(true);
    setPendingError("");
    try {
      const { data } = await API_CLIENT.post("/negotiations/simulate-offers");
      setMarketStatus(data.already_simulated ? "Les clubs ont déjà étudié votre effectif pour ce mercato."
        : data.offers ? `${data.offers} offre(s) reçue(s).` : "Aucun club avec un besoin à ce poste et le budget nécessaire.");
      setPendingTab("incoming");
      loadPending();
    } catch (e) {
      setPendingError(e.response?.data?.detail || "Impossible de simuler les offres.");
    } finally {
      setSimulatingOffers(false);
    }
  };

  const advanceMarket = async () => {
    setSimulatingOffers(true);
    setPendingError("");
    try {
      const { data } = await API_CLIENT.post("/negotiations/advance", { expected_round: marketBudget.market_round });
      setMarketStatus(`Tour ${data.market_round}/3 · ${data.offers} nouvelle(s) offre(s).`);
      await refreshAfterMutation();
    } catch (error) {
      setPendingError(error.response?.data?.detail || "Impossible d’avancer le mercato.");
      loadPending();
    } finally {
      setSimulatingOffers(false);
    }
  };

  const handleRejectPending = async (negId) => {
    try {
      await API_CLIENT.post(`/negotiations/${negId}/reject`);
      await refreshAfterMutation();
    } catch (e) {
      console.error("Reject failed:", e);
    }
  };

  const handleCounterPending = async (negId) => {
    const amount = parseInt(counterDrafts[negId], 10);
    if (!Number.isFinite(amount) || amount <= 0) return;
    try {
      await API_CLIENT.post(`/negotiations/${negId}/counter`, { counter_amount: amount });
      setCounterDrafts(d => ({ ...d, [negId]: "" }));
      await refreshAfterMutation();
    } catch (e) {
      console.error("Counter failed:", e);
    }
  };

  const handleWithdrawPending = async (negId) => {
    try {
      await API_CLIENT.post(`/negotiations/${negId}/withdraw`);
      await refreshAfterMutation();
    } catch (e) {
      console.error("Withdraw failed:", e);
    }
  };

  const filteredPlayers = useMemo(() => availablePlayers.filter(player =>
    (positionFilter === "ALL" || player.position === positionFilter)
    && `${player.name} ${player.team_name || ""}`.toLowerCase().includes(playerSearch.trim().toLowerCase())
    && (availabilityFilter === "all" || (availabilityFilter === "free" ? player.free_agent : player.transfer_listed))),
    [availablePlayers, positionFilter, availabilityFilter, playerSearch]);
  const incumbent = userTeam?.players?.find(player => player.position === selectedPlayer?.position && player.is_starter);
  const listedPlayer = userTeam?.players?.find(player => player.id === listedPlayerId);

  const updateListing = async (action) => {
    if (!listedPlayer) return;
    setListingBusy(true);
    setPendingError("");
    try {
      await API_CLIENT.put(`/negotiations/listings/${listedPlayerId}`, {
        listed: action !== "remove",
        asking_price: askingPrice === "" ? null : Number(askingPrice),
      });
      if (action === "propose") {
        const { data } = await API_CLIENT.post(`/negotiations/listings/${listedPlayerId}/propose`, {
          team_id: destinationClub || null,
        });
        setMarketStatus(data.offers || data.clubs_notified
          ? `${data.offers} offre(s) IA reçue(s) · ${data.clubs_notified} club(s) joueur averti(s).`
          : "Aucune nouvelle offre compatible avec ce prix et les besoins des clubs contactés.");
        setPendingTab("incoming");
      } else {
        setMarketStatus(action === "remove" ? "Joueur retiré de la liste." : "Joueur inscrit sur la liste des transferts.");
      }
    } catch (error) {
      setPendingError(error.response?.data?.detail || "Impossible de mettre à jour le joueur.");
    } finally {
      await refreshAfterMutation();
      setListingBusy(false);
    }
  };

  const handleOffer = async (amount = offerAmount, salary = offerSalary) => {
    if (!selectedPlayer) return;
    setSendingOffer(true);
    try {
      const replaceAndList = rosterRole === "starter" && listIncumbent ? incumbent?.id : null;
      const result = await onMakeOffer(selectedPlayer.id, amount, contractYears, salary, rosterRole, replaceAndList);
      setNegotiationResult(result);
      if (result.accepted || result.pending) {
        setSelectedPlayer(null);
        setMarketStatus(result.message || "Offre enregistrée.");
        if (result.accepted && replaceAndList) {
          setListedPlayerId(replaceAndList);
          setAskingPrice("");
        }
        await refreshAfterMutation();
      }
    } finally {
      setSendingOffer(false);
    }
  };

  const handleStartSeason = async () => {
    setStartingSeasonLoading(true);
    try {
      // In MP, delegate to App.js handler which gates via /mp2/*/ready so the
      // mercato only closes when every human player has voted.
      // In solo, same handler just calls /season/start directly.
      if (onSeasonStart) {
        const result = await onSeasonStart();
        // result may be: undefined (solo), or { fired, pending, ai_transfers }
        if (result && result.pending) {
          // MP: waiting on peers — refresh ready snapshot so the UI shows
          // "3/4 joueurs prêts" etc.
          loadMpSession();
        } else if (result && result.fired && result.ai_transfers) {
          setAiTransfers(result.ai_transfers);
        }
      }
    } catch (e) {
      console.error("Error starting season:", e);
    } finally {
      setStartingSeasonLoading(false);
    }
  };

  const handleCancelReady = async () => {
    if (!mpActive) return;
    try {
      await axios.delete(`${API}/mp2/${mp.sid}/ready`, {
        params: { token: mp.token, action: "season/start" },
      });
      loadMpSession();
    } catch (e) {
      console.error("Unready failed:", e);
    }
  };

  // Ready state derived from the session info (MP only).
  const seasonStartReady = mpSessionInfo?.ready?.["season/start"] || [];
  const totalPlayers = mpSessionInfo?.players?.length || 0;
  const meUsername = mp?.username;
  const iAmReady = meUsername ? seasonStartReady.includes(meUsername) : false;
  const waitingForPeers = mpActive && iAmReady && seasonStartReady.length < totalPlayers;

  const getTeamName = (teamId) => {
    const team = teams.find(t => t.id === teamId);
    return team ? team.abbr : "Unknown";
  };

  // Show AI transfers summary after season start
  if (aiTransfers !== null && phase === "regular") {
    return (
      <div className="animate-slide-up">
        <h2 className="font-heading" style={{ fontSize: 32, marginBottom: 8 }}>
          Saison lancée !
        </h2>
        <div style={{ color: "var(--text-2)", marginBottom: 24, fontSize: 14 }}>
          Les équipes adverses ont effectué leurs mouvements de transfert.
        </div>

        {aiTransfers.length === 0 ? (
          <div style={{ padding: "24px 20px", background: "var(--surface-1)", borderRadius: "var(--radius-sm)", color: "var(--text-2)", textAlign: "center" }}>
            Aucun transfert IA cette période d'offseason.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {aiTransfers.map((t, i) => (
              <div key={i} style={{
                display: "grid", gridTemplateColumns: "80px 1fr 32px 1fr 60px",
                alignItems: "center", gap: 12, padding: "12px 16px",
                background: "var(--surface-1)", borderRadius: "var(--radius-sm)",
                border: "1px solid var(--border)"
              }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-2)", textTransform: "uppercase" }}>
                  {t.team_abbr}
                </span>
                <div>
                  <div style={{ fontSize: 11, color: "var(--text-2)", textTransform: "uppercase", letterSpacing: 1 }}>Départ</div>
                  <div style={{ fontWeight: 600, fontSize: 13, color: "var(--danger)" }}>{t.out}</div>
                </div>
                <ArrowRight size={16} style={{ color: "var(--text-2)" }} />
                <div>
                  <div style={{ fontSize: 11, color: "var(--text-2)", textTransform: "uppercase", letterSpacing: 1 }}>Arrivée</div>
                  <div style={{ fontWeight: 600, fontSize: 13, color: "var(--success)" }}>{t.in}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <span className={"pos-badge pos-" + t.position} style={{ fontSize: 10 }}>{t.position}</span>
                  {t.rating_change > 0 && (
                    <div style={{ fontSize: 11, color: "var(--success)", fontWeight: 700, marginTop: 2 }}>
                      +{t.rating_change}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: 24, padding: "14px 20px", background: "var(--success-dim)", border: "1px solid var(--success-border)", borderRadius: "var(--radius-sm)", color: "var(--success)", fontSize: 13 }}>
          <strong>La saison régulière a commencé.</strong> Rendez-vous dans l'onglet Calendrier pour jouer votre premier match.
        </div>
      </div>
    );
  }

  // Locked during regular season / playoffs
  if (phase !== "preseason") {
    return (
      <div className="animate-slide-up">
        <h2 className="font-heading" style={{ fontSize: 32, marginBottom: 24 }}>
      Mercato
        </h2>
        <div style={{
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          padding: "60px 40px", background: "var(--surface-1)", borderRadius: "var(--radius-lg)",
          border: "1px solid var(--border)", textAlign: "center", gap: 16
        }}>
          <Lock size={48} style={{ color: "var(--text-2)", opacity: 0.5 }} />
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>
              Mercato fermé
            </div>
            <div style={{ color: "var(--text-2)", fontSize: 14, maxWidth: 400 }}>
              Les négociations de transfert ne sont disponibles que pendant la période d'offseason,
              avant le début de chaque saison.
            </div>
          </div>
          <div style={{
            marginTop: 8, padding: "8px 16px", background: "var(--surface-2)",
            borderRadius: "var(--radius-xs)", fontSize: 12, color: "var(--text-2)", fontFamily: "var(--font-mono)"
          }}>
          <strong style={{ color: "var(--accent)" }}>{phase === "regular" ? "Saison régulière" : phase === "playoffs" ? "Playoffs" : "Inter-split"}</strong>
          </div>
        </div>
        <section className="v-panel" style={{marginTop:18}}>
          <div className="v-head"><h3>Préparer le prochain mercato</h3>
            <button className="btn-primary" onClick={() => navigate("scouting")}>Observer les joueurs →</button>
          </div>
          <div className="v-row">
            <span>Contrats en dernière année</span>
            <strong>{userTeam.players.filter(p => p.contract_years === 1).map(p => p.name).join(", ") || "Aucun"}</strong>
            <button className="v-link" onClick={() => navigate("finances")}>Voir les contrats →</button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="animate-slide-up">
      <div style={{ display: "flex", flexWrap:"wrap", gap:14, justifyContent: "space-between", alignItems: "flex-start", marginBottom: 24 }}>
        <div>
          <h2 className="font-heading" style={{ fontSize: 32, marginBottom: 4 }}>
            Négociations de Transfert
          </h2>
          <div style={{ fontSize: 13, color: "var(--success)", fontWeight: 600 }}>
            ● Période d'offseason — Mercato ouvert
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
          {waitingForPeers ? (
            <button
              className="btn-secondary"
              style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 20px" }}
              onClick={handleCancelReady}
              data-testid="cancel-ready-btn"
            >
              <Hourglass size={18} />
              Annuler mon vote
            </button>
          ) : (
            <button
              className="btn-primary"
              style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 20px" }}
              onClick={handleStartSeason}
              disabled={startingSeasonLoading}
              data-testid="start-season-btn"
            >
              <RocketLaunch size={18} />
              {startingSeasonLoading ? "Lancement..." : mpActive ? "Prêt à lancer" : "Lancer la saison"}
            </button>
          )}
          {mpActive && totalPlayers > 0 && (
            <div style={{ fontSize: 12, color: "var(--text-2)" }}>
              {seasonStartReady.length} / {totalPlayers} joueur{totalPlayers > 1 ? "s" : ""} prêt{seasonStartReady.length > 1 ? "s" : ""}
              {seasonStartReady.length > 0 && (
                <span style={{ marginLeft: 6, color: "var(--text-2)" }}>
                  · {seasonStartReady.join(", ")}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, marginBottom: 16 }}>
        <button type="button" className="btn-secondary" disabled={simulatingOffers} onClick={simulateOffers}>Simuler les offres des clubs IA</button>
        {marketBudget && <button type="button" className="btn-secondary" disabled={simulatingOffers || marketBudget.market_round >= 3} onClick={advanceMarket}>
          Passer au tour suivant · {marketBudget.market_round}/3
        </button>}
        <span role="status">{marketStatus}</span>
      </div>
      {marketBudget && (
        <p style={{ color: "var(--text-2)", fontSize: 13 }}>
          Trésorerie {formatMoney(marketBudget.cash)} € · Masse salariale {formatMoney(marketBudget.payroll)} €/an · Marge après engagements {formatMoney(marketBudget.available)} €
        </p>
      )}
      <nav className="v-tabs" aria-label="Opérations de mercato" style={{margin:"16px 0"}}>
        {["Tout","Recruter","Vendre","Offres"].map(label => <button key={label} aria-pressed={area===label} onClick={() => setArea(label)}>
          {label}{label==="Offres" && " ("+(pending.incoming.length+pending.outgoing.length)+")"}</button>)}
      </nav>
      <section hidden={area!=="Tout" && area!=="Vendre"} className="v-panel" style={{marginBottom:20,padding:18}}>
        <h3 style={{ margin: "0 0 10px" }}>Liste des transferts</h3>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
          <label style={{ display: "grid", gap: 4 }}>
            Joueur de ton effectif
            <select value={listedPlayerId} onChange={event => {
              const player = userTeam.players.find(p => p.id === event.target.value);
              setListedPlayerId(event.target.value);
              setAskingPrice(player?.transfer_asking_price ?? "");
            }}>
              <option value="">Sélectionner un joueur</option>
              {userTeam.players.map(player => (
                <option key={player.id} value={player.id}>
                  {player.name} · {player.position}{player.transfer_listed ? " · En vente" : ""}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: "grid", gap: 4 }}>
            Prix demandé (€)
            <input type="number" min="0" max="50000000" placeholder="Estimation du club" value={askingPrice}
              onChange={event => setAskingPrice(event.target.value)} />
          </label>
          <label style={{ display: "grid", gap: 4 }}>
            Club à contacter
            <select value={destinationClub} onChange={event => setDestinationClub(event.target.value)}>
              <option value="">Tous les clubs</option>
              {teams.filter(team => team.id !== userTeam.id).map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
            </select>
          </label>
          <button type="button" className="btn-secondary" disabled={!listedPlayer || listingBusy} onClick={() => updateListing("list")}>
            {listedPlayer?.transfer_listed ? "Mettre à jour le prix" : "Mettre en vente"}
          </button>
          <button type="button" className="btn-primary" disabled={!listedPlayer || listingBusy} onClick={() => updateListing("propose")}>
            Proposer aux clubs
          </button>
          {listedPlayer?.transfer_listed && (
            <button type="button" className="btn-secondary" disabled={listingBusy} onClick={() => updateListing("remove")}>Retirer de la liste</button>
          )}
        </div>
      </section>
      {pendingError && <p role="alert">{pendingError}</p>}
      {area==="Offres" && !pending.incoming.length && !pending.outgoing.length && <p>Aucune offre en cours.</p>}
      {(area==="Offres" || area==="Tout") && (pending.incoming.length > 0 || pending.outgoing.length > 0) && (
        <div style={{ marginBottom: 24, padding: 16, background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "var(--radius-sm)" }}>
          <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <button
              className={pendingTab === "incoming" ? "btn-primary" : "btn-secondary"}
              onClick={() => setPendingTab("incoming")}
              data-testid="pending-tab-incoming"
            >
              Reçues ({pending.incoming.length})
            </button>
            <button
              className={pendingTab === "outgoing" ? "btn-primary" : "btn-secondary"}
              onClick={() => setPendingTab("outgoing")}
              data-testid="pending-tab-outgoing"
            >
              Envoyées ({pending.outgoing.length})
            </button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {pendingTab === "incoming" && pending.incoming.length === 0 && (
              <div style={{ color: "var(--text-2)", fontSize: 13 }}>Aucune offre reçue.</div>
            )}
            {pendingTab === "outgoing" && pending.outgoing.length === 0 && (
              <div style={{ color: "var(--text-2)", fontSize: 13 }}>Aucune offre envoyée.</div>
            )}
            {(pendingTab === "incoming" ? pending.incoming : pending.outgoing).map(n => (
              <div key={n.id} ref={n.id === focusedOffer ? focusedRow : undefined}
                tabIndex={n.id === focusedOffer ? -1 : undefined} style={{
                outline: n.id === focusedOffer ? "2px solid var(--accent)" : undefined,
                padding: "12px 14px", background: "var(--surface-2)", borderRadius: "var(--radius-xs)",
                border: "1px solid var(--border)",
                display: "grid", gridTemplateColumns: "1fr auto", gap: 12, alignItems: "center"
              }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 2 }}>
                    {n.player_name} <span className={"pos-badge pos-" + n.player_position} style={{ fontSize: 10, marginLeft: 6 }}>{n.player_position}</span>
                    <span style={{ marginLeft: 8, fontSize: 12, color: "var(--text-2)" }}>({n.player_rating})</span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-2)" }}>
                    {pendingTab === "incoming"
                      ? <>De <strong>{n.from_team_name || n.from_team_abbr}</strong></>
                      : <>Vers <strong>{n.to_team_name || n.to_team_abbr}</strong></>}
                    {" · "}{formatMoney(n.offered_amount)} de transfert
                    {n.offered_salary != null && <> · {formatMoney(n.offered_salary)}/an</>}
                    {" · "}{n.contract_years} an(s)
                    {" · "}{n.roster_role === "reserve" ? "Remplaçant" : "Titulaire"}
                    {n.status === "countered" && <span style={{ color: "var(--amber)", marginLeft: 6 }}>● contre-offre</span>}
                  </div>
                </div>
                {pendingTab === "incoming" ? (
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    {n.status !== "countered" && n.counter_amount == null && <><input
                      type="number"
                      placeholder="Contre-offre"
                      value={counterDrafts[n.id] || ""}
                      onChange={e => setCounterDrafts(d => ({ ...d, [n.id]: e.target.value }))}
                      style={{ width: 110, padding: "6px 8px", background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "var(--radius-xs)", color: "var(--text-1)" }}
                      data-testid={"counter-input-" + n.id}
                    />
                    <button className="btn-secondary" onClick={() => handleCounterPending(n.id)} data-testid={"counter-btn-" + n.id}>
                      Contre
                    </button></>}
                    <button className="btn-primary" onClick={() => handleAcceptPending(n.id)} data-testid={"accept-btn-" + n.id}>
                      <Check size={14} />
                    </button>
                    <button className="btn-secondary" onClick={() => handleRejectPending(n.id)} data-testid={"reject-btn-" + n.id}>
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <button className="btn-secondary" onClick={() => handleWithdrawPending(n.id)} data-testid={"withdraw-btn-" + n.id}>
                    Retirer
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div hidden={area!=="Tout" && area!=="Recruter"}>
      <div style={{ marginBottom: 24, display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input aria-label="Chercher un joueur ou un club" placeholder="Joueur ou club" value={playerSearch}
          onChange={event => { setPlayerSearch(event.target.value); setVisiblePlayers(20); }} />
        <select aria-label="Disponibilité" value={availabilityFilter} onChange={event => setAvailabilityFilter(event.target.value)}>
          <option value="all">Toutes les disponibilités</option>
          <option value="listed">Sur la liste des transferts</option>
          <option value="free">Agents libres</option>
        </select>
        {["ALL", "TOP", "JUNGLE", "MID", "ADC", "SUPPORT"].map(pos => (
          <button
            key={pos}
            className={positionFilter === pos ? "btn-primary" : "btn-secondary"}
            onClick={() => setPositionFilter(pos)}
            data-testid={"filter-" + pos}
          >
            {pos === "ALL" ? "Tous" : pos}
          </button>
        ))}
      </div>

      {loadingPlayers ? (
        <div style={{ padding: 40, textAlign: "center", color: "var(--text-2)" }}>
          Chargement des joueurs disponibles...
        </div>
      ) : (
        <div className="grid-4">
          {filteredPlayers.slice(0, visiblePlayers).map(player => {
            const imgUrl = playerImages[player.name.toLowerCase()];
            return (
              <motion.div
                key={player.id}
                className="card"
                style={{ padding: 16, cursor: "pointer" }}
                whileHover={{ y: -4 }}
                onClick={() => {
                  setSelectedPlayer(player);
                  setOfferAmount(player.asking_price);
                  setContractYears(2);
                  setOfferSalary(player.asking_salary);
                  setRosterRole("starter");
                  setListIncumbent(false);
                  setNegotiationResult(null);
                }}
                data-testid={"negotiation-player-" + player.id}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ width: 40, height: 40, borderRadius: "50%", overflow: "hidden", flexShrink: 0, background: "var(--surface-1)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 700 }}>
                      {imgUrl
                        ? <img loading="lazy" src={imgUrl} alt={player.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} onError={e => { e.currentTarget.style.display="none"; }} />
                        : player.name.substring(0, 2).toUpperCase()
                      }
                    </div>
                    <div>
                      <div style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                        {player.name}
                        <span style={{ fontSize: 14 }}>{toFlag(player.nationality)}</span>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-2)" }}>
                        {player.team_name || getTeamName(player.team_id)}{player.transfer_listed ? " · En vente" : ""}
                      </div>
                    </div>
                  </div>
                  <span className={"pos-badge pos-" + player.position}>{player.position}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div className="font-stats" style={{ fontSize: 24, fontWeight: 700, color: "var(--accent)" }}>
                    {player.rating}
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 12, color: "var(--text-2)" }}>Valeur estimée</div>
                    <div className="font-stats" style={{ color: "var(--amber)" }}>
                      {formatMoney(player.asking_price)}
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
      {!loadingPlayers && !filteredPlayers.length && <p>Aucun joueur ne correspond aux filtres.</p>}
      {filteredPlayers.length > visiblePlayers && (
        <button type="button" className="btn-secondary" onClick={() => setVisiblePlayers(count => count + 20)}>
          Afficher plus de joueurs ({visiblePlayers}/{filteredPlayers.length})
        </button>
      )}
      </div>

      <AnimatePresence>
        {selectedPlayer && (
          <PlayerDetailModal
            player={{ ...selectedPlayer, team_abbr: selectedPlayer.free_agent ? "Agent libre" : getTeamName(selectedPlayer.team_id) }}
            onClose={() => { setSelectedPlayer(null); setNegotiationResult(null); }}
            actions={
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {/* Offer slider */}
                <div style={{ background: "var(--surface-1)", borderRadius: "var(--radius-sm)", padding: "14px 16px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                    <label htmlFor="transfer-fee" style={{ fontSize: 13, color: "var(--text-2)" }}>Indemnité au club</label>
                    <span className="font-stats" style={{ fontSize: 20, fontWeight: 700, color: "var(--amber)" }}>
                      {formatMoney(offerAmount)} EUR
                    </span>
                  </div>
                  <input id="transfer-fee" type="number" min={0} step="any"
                    value={offerAmount}
                    disabled={selectedPlayer.free_agent}
                    onChange={e => { setOfferAmount(Math.max(0, Math.trunc(Number(e.target.value)))); setNegotiationResult(null); }}
                    style={{ width: "100%" }}
                    data-testid="offer-slider"
                  />
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--text-2)", marginTop: 4 }}>
                    <span>Demandé {formatMoney(selectedPlayer.asking_price)}</span>
                    <span>Budget: {formatMoney(userTeam.budget)}</span>
                  </div>
                </div>
                <label style={{ display: "grid", gap: 5 }}>
                  Salaire annuel proposé au joueur
                  <input type="number" min={0} step="any" value={offerSalary}
                    onChange={e => { setOfferSalary(Math.max(0, Math.trunc(Number(e.target.value)))); setNegotiationResult(null); }} />
                  <small>Demandé {formatMoney(selectedPlayer.term_salary[rosterRole][contractYears])}/an · Coût total {formatMoney(offerAmount + offerSalary * contractYears)}</small>
                  {marketBudget && <small>Marge estimée après offre {formatMoney(marketBudget.available - offerAmount - Math.ceil(offerSalary / 2))} €</small>}
                </label>
                <label style={{ display: "grid", gap: 5 }}>
                  Rôle proposé
                  <select value={rosterRole} onChange={event => {
                    const role = event.target.value;
                    setRosterRole(role);
                    setOfferSalary(selectedPlayer.term_salary[role][contractYears]);
                    setNegotiationResult(null);
                  }}>
                    <option value="starter">Titulaire</option>
                    <option value="reserve">Remplaçant</option>
                  </select>
                </label>
                {incumbent && rosterRole === "starter" && (
                  <label>
                    <input type="checkbox" checked={listIncumbent} onChange={event => setListIncumbent(event.target.checked)} />
                    {" "}Inscrire {incumbent.name} sur la liste des transferts après signature
                  </label>
                )}

                {/* Contract duration */}
                <div>
                  <div style={{ fontSize: 12, color: "var(--text-2)", marginBottom: 8 }}>Durée du contrat</div>
                  <div style={{ display: "flex", gap: 8 }}>
                    {[1, 2, 3].map(years => (
                      <button key={years}
                        className={contractYears === years ? "btn-primary" : "btn-secondary"}
                        onClick={() => { setContractYears(years); setOfferSalary(selectedPlayer.term_salary[rosterRole][years]); }}
                        style={{ flex: 1 }}
                        data-testid={"contract-" + years + "y"}
                      >
                        {years} an{years > 1 ? "s" : ""}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Result banner */}
                {negotiationResult && (
                  <div style={{
                    padding: 14,
                    background: negotiationResult.accepted ? "var(--success-dim)" : negotiationResult.pending ? "var(--amber-dim)" : "var(--danger-dim)",
                    border: "1px solid " + (negotiationResult.accepted ? "var(--success-border)" : negotiationResult.pending ? "var(--amber-border)" : "var(--danger-border)"),
                    borderRadius: "var(--radius-sm)"
                  }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                      {negotiationResult.accepted
                        ? <Check size={18} style={{ color: "var(--success)" }} />
                        : negotiationResult.pending
                          ? <Coins size={18} style={{ color: "var(--amber)" }} />
                          : <X size={18} style={{ color: "var(--danger)" }} />}
                      <strong>{negotiationResult.accepted ? "Offre acceptée !" : negotiationResult.pending ? "Offre envoyée" : "Offre refusée"}</strong>
                    </div>
                    <div style={{ fontSize: 13 }}>{negotiationResult.message}</div>
                    {negotiationResult.counter_offer && (
                      <button className="btn-secondary" style={{ marginTop: 10, width: "100%" }}
                        disabled={sendingOffer || !negotiationResult.counter_offer.affordable}
                        onClick={() => {
                          setOfferAmount(negotiationResult.counter_offer.amount);
                          setOfferSalary(negotiationResult.counter_offer.salary);
                          handleOffer(negotiationResult.counter_offer.amount, negotiationResult.counter_offer.salary);
                        }}>
                        Accepter · {formatMoney(negotiationResult.counter_offer.amount)} + {formatMoney(negotiationResult.counter_offer.salary)}/an
                      </button>
                    )}
                  </div>
                )}

                <button className="btn-primary" style={{ width: "100%" }}
                  onClick={() => handleOffer()} disabled={sendingOffer || offerAmount + Math.ceil(offerSalary / 4) > userTeam.budget}
                  data-testid="submit-offer-btn">
                  <Coins size={18} style={{ marginRight: 8 }} />
                  Envoyer l'offre
                </button>
              </div>
            }
          />
        )}
      </AnimatePresence>
    </div>
  );
};

export default NegotiationsPage;
