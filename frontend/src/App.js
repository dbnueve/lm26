import React, { useState, useEffect, useCallback, useRef } from "react";
import { PageStack, leaveDetails } from "./components/DetailPage";
import "@/App.css";
import "@/Workspace.css";
import "@/V3.css";
import axios from "axios";
import { AnimatePresence } from "framer-motion";
import { API, API_CLIENT, PlayerImagesContext, TeamLogosContext, TeamModalContext, withTimeout, useSession } from "./shared";
import { needsGameRefresh, ownMatch } from "./mpEvents";
import { useMp2Socket } from "./hooks/useMp2Socket";

import TeamLogo from "./components/TeamLogo";
import TeamPicker from "./components/TeamPicker";
import PlayerDetailModal from "./components/PlayerDetailModal";
import ChampionProfile from "./components/ChampionProfile";
import Navigation from "./components/Navigation";
import Dashboard from "./components/Dashboard";
import RosterPage from "./components/RosterPage";
import NegotiationsPage from "./components/NegotiationsPage";
import TrainingPage from "./components/TrainingPage";
import SchedulePage from "./components/SchedulePage";
import StandingsPage from "./components/StandingsPage";
import PlayoffsPage from "./components/PlayoffsPage";
import StatsPage from "./components/StatsPage";
import ScoutingPage from "./components/ScoutingPage";
import HistoryPage from "./components/HistoryPage";
import TacticsPage from "./components/TacticsPage";
import InboxPage from "./components/InboxPage";
import FinancesPage from "./components/FinancesPage";
import MatchSimulation from "./components/MatchSimulation";
import DraftSystem from "./components/DraftSystem";
import { setDdVersion } from "./components/ddHelpers";
import PlayoffSeriesModal from "./components/PlayoffSeriesModal";
import Toast from "./components/Toast";
import InternationalModal from "./components/InternationalModal";
import SplitEndOverlay from "./components/SplitEndOverlay";
import SaveSelectionPage from "./components/SaveSelectionPage";
import TeamDetailModal from "./components/TeamDetailModal";
import ErrorBoundary from "./components/ErrorBoundary";

// Main App Component
function App() {
  const [gameState, setGameState] = useState({
    initialized: false,
    userTeam: null
  });
  const [teams, setTeams] = useState([]);
  const [userTeamData, setUserTeamData] = useState(null);
  const [schedule, setSchedule] = useState([]);
  const [playoffBracket, setPlayoffBracket] = useState(null);
  const [standings, setStandings] = useState([]);
  const [champions, setChampions] = useState({});
  const [playerImages, setPlayerImages] = useState({});
  const [teamLogos, setTeamLogos] = useState({});
  const [profiles, setProfiles] = useState([]);
  const openProfile = useCallback(item => setProfiles(stack => [...stack, item]), []);
  const openTeam = useCallback((id, abbr) => openProfile({ team: { id, abbr } }), [openProfile]);
  const [currentPage, setCurrentPage] = useState(() => window.location.hash === "#inbox" ? "inbox" : "dashboard");
  const [activeMatch, setActiveMatch] = useState(null);
  const [storageFailed, setStorageFailed] = useState(false);
  const [activePlayoffMatch, setActivePlayoffMatch] = useState(null);
  const [playoffsRefreshKey, setPlayoffsRefreshKey] = useState(0);
  const [showDraft, setShowDraft] = useState(false);
  const [draftCompleted, setDraftCompleted] = useState(false);
  const [draftState, setDraftState] = useState(null);
  const [toast, setToast] = useState(null);
  const [showSaveSelection, setShowSaveSelection] = useState(false);
  const [unreadInbox, setUnreadInbox] = useState(0);
  const [focusedOffer, setFocusedOffer] = useState(null);
  const [focusedProspect, setFocusedProspect] = useState(null);
  // Split continuity
  const [splitStatus, setSplitStatus] = useState(null);
  const [showSplitEnd, setShowSplitEnd] = useState(false);
  const [showInternational, setShowInternational] = useState(false);

  // Multiplayer state: now lives in SessionProvider (shared.js). The legacy
  // `multiplayerSession` glue that gated MultiplayerHub has been removed.
  //
  // In MP we also track the full players roster (token-less view from
  // /mp2/{sid}/info) so we can detect PvP matches (both teams taken by humans)
  // and drive the shared "ready to play" gate + auto-draft open across peers.
  const [mp2Players, setMp2Players] = useState([]); // [{username, team_id}]
  // When a PvP match gate fires (both players voted "Prêt"), we auto-open
  // the DraftSystem for each peer. This carries the match metadata across
  // the async WS event → state change → render boundary.
  const [pvpDraftMatch, setPvpDraftMatch] = useState(null);
  // Versus draft state streamed from the server (via `mp_draft_update` WS
  // broadcasts + /mp2/{sid}/draft fetch). Null in solo or before start.
  const [mpDraftState, setMpDraftState] = useState(null);
  const resumedDraftRef = useRef(null);

  const showToast = (message, type = "info") => {
    setToast({ message, type });
  };

  // Fetch lolesports player headshots + team logos once on mount
  useEffect(() => {
    const controller = new AbortController();
    axios.get(API + "/player-images", { signal: controller.signal })
      .then(r => setPlayerImages(r.data))
      .catch(e => { if (!axios.isCancel(e)) console.error("player-images:", e); });
    axios.get(API + "/team-logos", { signal: controller.signal })
      .then(r => setTeamLogos(r.data))
      .catch(e => { if (!axios.isCancel(e)) console.error("team-logos:", e); });
    return () => controller.abort();
  }, []);

  // Multiplayer session is shared by the whole app. Keep the current MP context
  // available before defining solo save callbacks so those callbacks can explicitly
  // leave MP before touching the solo save API.
  const mp2 = useSession();

  // Defined here (before loadGameData) so loadGameData can call it after a
  // reconnect/poll to hydrate userTeamData from the server-resolved user_team.
  const teamRequest = useRef(0);
  const gameRequest = useRef(0);
  const draftRequest = useRef(0);
  const loadUserTeam = useCallback(async (teamId) => {
    const request = ++teamRequest.current;
    try {
      const response = await API_CLIENT.get("/teams/" + teamId);
      if (request === teamRequest.current) setUserTeamData(response.data);
    } catch (e) {
      console.error("Error loading user team:", e);
    }
  }, []);

  const loadGameData = useCallback(async () => {
    const request = ++gameRequest.current;
    try {
      const [teamsRes, scheduleRes, standingsRes, championsRes, playoffsRes, stateRes] = await withTimeout(
        Promise.all([
          API_CLIENT.get("/teams"),
          API_CLIENT.get("/schedule", { params: { summary: true } }),
          API_CLIENT.get("/standings"),
          API_CLIENT.get("/draft/champions"),
          API_CLIENT.get("/playoffs").catch(() => ({ data: null })),
          API_CLIENT.get("/game/state").catch(() => ({ data: {} })),
        ])
      );

      if (request !== gameRequest.current) return;
      if (stateRes.data?.dd_version) setDdVersion(stateRes.data.dd_version);
      setTeams(teamsRes.data);
      setSchedule(scheduleRes.data);
      setStandings(standingsRes.data);
      setChampions(championsRes.data);
      setPlayoffBracket(playoffsRes.data?.active ? playoffsRes.data : null);
      // Sync user_team from the server. Critical in MP:
      //   - After reconnect, middleware resolves user_team from
      //     session.players[token] → must hydrate so we land on the dashboard.
      //   - After fresh MP create/join (no team yet), server returns null
      //     → must overwrite any leftover userTeam from a previous solo slot,
      //     otherwise we skip TeamPicker and land on a stale team's dashboard.
      // We only authoritatively sync when the server actually returned a
      // user_team field (not when /game/state failed and stateRes.data is {}).
      const stateData = stateRes.data || {};
      const serverHasState = "user_team" in stateData;
      const serverUserTeam = stateData.user_team || null;
      setGameState(prev => {
        const next = { ...prev };
        if (stateData.season) next.season = stateData.season;
      if (stateData.league) next.league = stateData.league;
        if (stateData.phase) next.phase = stateData.phase;
        if (stateData.patch_label) next.patchLabel = stateData.season > 2026 ? stateData.patch_label + " (référence 2026)" : stateData.patch_label;
        if (serverHasState && serverUserTeam !== prev.userTeam) {
          next.userTeam = serverUserTeam;
        }
        return next;
      });
      if (serverUserTeam) {
        // Fire and forget — userTeamData hydration shouldn't block loadGameData.
        loadUserTeam(serverUserTeam);
      } else if (serverHasState) {
        teamRequest.current++;
        // Server says no team picked → clear stale data from a previous slot.
        setUserTeamData(null);
      }
      API_CLIENT.get("/inbox").then(r => { if (request === gameRequest.current) setUnreadInbox(r.data.unread_total || 0); }).catch(() => {});
    } catch (e) {
      console.error("Error loading game data:", e);
    }
  }, [loadUserTeam]);

  // ── MP2 WebSocket wiring ────────────────────────────────────────────────────
  // When a multiplayer session is active, subscribe to its WS and refetch
  // game data on any server-pushed event. This is the simplest possible
  // sync strategy: server is truth, frontend just reacts to "something changed".
  const refreshTimer = useRef(null);
  useEffect(() => () => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = null;
  }, [mp2.sid, mp2.token]);
  const onMp2Event = useCallback((event, data) => {
    // Fan-out to any listening component (e.g. TeamPicker refreshes its
    // "taken teams" map on peer picks). Skip heartbeat noise.
    if (event !== "ping" && event !== "pong") {
      try {
        window.dispatchEvent(new CustomEvent("mp2:session_event", {
          detail: { event, data },
        }));
      } catch { /* CustomEvent unsupported in very old browsers — ignore */ }
    }
    // Ignore purely informational events; react to anything state-related.
    if (event === "storage_status") setStorageFailed(Boolean(data?.failed));
    if (event === "hello") setStorageFailed(Boolean(data?.save_failed));
    if (!needsGameRefresh(event)) return;
    if (event === "state_changed" && data?.trigger === "split/next") {
      setShowSplitEnd(false);
      setShowInternational(false);
      setSplitStatus(null);
      setActivePlayoffMatch(null);
      setMpDraftState(null);
      setCurrentPage("dashboard");
      resumedDraftRef.current = null;
    }
    // Merge simultaneous notifications without delaying subsequent bursts.
    if (refreshTimer.current === null) {
      refreshTimer.current = setTimeout(() => {
        refreshTimer.current = null;
        loadGameData();
      }, 100);
    }
  }, [loadGameData]);
  const socket = useMp2Socket(mp2.sid, mp2.token, onMp2Event);

  // Keep the roster (players + their team_ids) in sync whenever an MP session
  // is active. Used to drive PvP detection in <MatchSimulation />.
  const refreshMp2Roster = useCallback(async () => {
    if (!mp2.sid) return;
    try {
      const res = await axios.get(`${API}/mp2/${mp2.sid}/info`, {
        params: mp2.token ? { token: mp2.token } : {},
      });
      setMp2Players(res.data?.players || []);
    } catch (e) {
      // Non-fatal: the UI falls back to solo behaviour if roster is missing.
      console.warn("mp2 roster refresh failed:", e);
    }
  }, [mp2.sid, mp2.token]);

  useEffect(() => {
    if (!mp2.sid) { setMp2Players([]); return; }
    refreshMp2Roster();
  }, [mp2.sid, refreshMp2Roster]);

  useEffect(() => {
    if (!mp2.sid) return;
    const handler = (evt) => {
      const ev = evt?.detail?.event;
      // Roster changes on team_picked / peer_joined / ready_changed / state_changed.
      if (["hello", "team_picked", "peer_joined", "ready_changed", "state_changed"].includes(ev)) {
        refreshMp2Roster();
      }
      const trigger = evt?.detail?.data?.trigger;
      if (ev === "state_changed" && typeof trigger === "string" && trigger.startsWith("match:")) {
        const match = ownMatch(schedule, trigger.slice(6), gameState.userTeam);
        if (!match) return;
        setActiveMatch(match);
        setPvpDraftMatch(match);
        setShowDraft(true);
      }
    };
    window.addEventListener("mp2:session_event", handler);
    return () => window.removeEventListener("mp2:session_event", handler);
  }, [mp2.sid, refreshMp2Roster, schedule, gameState.userTeam]);

  // The other PvP client posts the result. Fetch that replay only, once played.
  useEffect(() => {
    if (!activeMatch?.id || activeMatch.match_details) return;
    const match = schedule.find(m => m.id === activeMatch.id && m.played);
    if (!match) return;
    let cancelled = false;
    API_CLIENT.get("/match/" + encodeURIComponent(match.id)).then(({ data }) => {
      if (!cancelled && data.match_details) setActiveMatch(data);
    }).catch(() => {
      if (!cancelled) showToast("Impossible de charger le match. Actualise pour réessayer.", "error");
    });
    return () => { cancelled = true; };
  }, [schedule, activeMatch?.id, activeMatch?.match_details]);

  const loadSplitStatus = useCallback(async (userTeamId) => {
    try {
      const res = await API_CLIENT.get("/split/status");
      setSplitStatus(res.data);
      if (res.data.is_offseason && userTeamId) {
        // Check if international tournament is done before showing split end
        try {
          const intlRes = await API_CLIENT.get("/international");
          if (intlRes.data.completed) {
            setShowSplitEnd(true);
          } else {
            setShowInternational(true);
          }
        } catch {
          // Tournament not started yet — show it
          setShowInternational(true);
        }
      }
    } catch (e) {
      console.error("Error loading split status:", e);
    }
  }, []);

  // In MP, shared progression actions go through /mp2/{sid}/ready and only
  // fire once every player has voted. Returns the inner "result" (or null if
  // still waiting on peers). In solo, just hits the endpoint directly.
  const mpReady = useCallback(async (action) => {
    if (!mp2.sid || !mp2.token) return { fired: true, result: null }; // solo
    const res = await axios.post(`${API}/mp2/${mp2.sid}/ready`, {
      token: mp2.token,
      action,
    });
    return res.data; // { info, fired, result }
  }, [mp2.sid, mp2.token]);

  const handleNextSplit = async () => {
    try {
      let newSplitLabel = null;
      if (mp2.sid) {
        const voted = await mpReady("split/next");
        if (!voted.fired) {
          showToast("En attente des autres joueurs…", "info");
          return;
        }
        newSplitLabel = voted.result?.new_split?.label;
      } else {
        const res = await API_CLIENT.post("/split/next");
        newSplitLabel = res.data?.new_split?.label;
      }
      setShowSplitEnd(false);
      setShowInternational(false);
      setCurrentPage(window.location.hash === "#inbox" ? "inbox" : "dashboard");
      // Reload everything
      await loadGameData();
      const newUserTeam = gameState.userTeam;
      if (newUserTeam) await loadUserTeam(newUserTeam);
      await loadSplitStatus(newUserTeam);
      showToast(newSplitLabel ? `Nouveau split : ${newSplitLabel} !` : "Nouveau split !", "success");
    } catch (e) {
      console.error("Error advancing split:", e);
      showToast("Erreur lors du passage au split suivant", "error");
    }
  };

  const handleChangeTeam = async () => {
    try {
      await API_CLIENT.post("/split/next?change_team=true");
      setShowSplitEnd(false);
      setShowInternational(false);
      setUserTeamData(null);
      setCurrentPage("dashboard");
      setGameState(prev => ({ ...prev, userTeam: null, phase: "preseason" }));
      await loadGameData();
    } catch (error) {
      showToast(error.response?.data?.detail || "Changement d’équipe impossible", "error");
    }
  };

  const getSlotStorageKey = (league) => `esports_manager_active_slot_${league || "LEC"}`;

  const loadSlot = async (slot) => {
    // A solo save must never inherit the active multiplayer session.
    // API_CLIENT injects the MP session id into requests, so clear it first.
    if (mp2.sid) mp2.clearSession();
    const res = await API_CLIENT.post(`/saves/${slot}/load`);
    const league = res.data.league || "LEC";
    localStorage.setItem(getSlotStorageKey(league), slot);
    setGameState({ initialized: res.data.initialized, userTeam: res.data.user_team, league, phase: res.data.phase || "regular" });
    if (res.data.user_team) await loadUserTeam(res.data.user_team);
    await loadGameData();
    await loadSplitStatus(res.data.user_team);
    setShowSaveSelection(false);
  };

  const startNewSlot = async (slot, league = "LEC", overwrite = false) => {
    // Starting a solo game must leave the multiplayer context completely.
    if (mp2.sid) mp2.clearSession();
    await API_CLIENT.post(`/saves/${slot}/new`, { league, overwrite });
    localStorage.setItem(getSlotStorageKey(league), slot);
    setGameState({ initialized: true, userTeam: null, league });
    await loadGameData();
    setShowSaveSelection(false);
  };

  const goToSaveSelection = () => {
    gameRequest.current++;
    teamRequest.current++;
    draftRequest.current++;
    setStorageFailed(false);
    // Leaving MP for the solo save picker must also clear the MP context.
    if (mp2.sid) mp2.clearSession();
    // Clear all possible slot keys
    ["LEC", "LCK", "LCS", "CBLOL", "LPL"].forEach(l => {
      localStorage.removeItem(getSlotStorageKey(l));
    });
    setShowSaveSelection(true);
  };

  useEffect(() => {
    const initGame = async () => {
      if (mp2.sid && mp2.token) {
        try {
          const { data } = await axios.get(API + "/game/state", {
            params: { session_id: mp2.sid, mp_token: mp2.token },
          });
          setGameState(prev => ({ ...prev, initialized: data.initialized, userTeam: data.user_team,
            phase: data.phase, patchLabel: data.patch_label }));
          await loadGameData();
          return;
        } catch (error) {
          if (![401, 403, 404].includes(error.response?.status)) return;
          mp2.clearSession();
        }
      }
      // Try to find any saved slot from any league
      let foundSlot = null;
      let foundLeague = "LEC";
      ["LEC", "LCK", "LCS", "CBLOL", "LPL"].forEach(l => {
        const slot = localStorage.getItem(getSlotStorageKey(l));
        if (slot && !foundSlot) {
          foundSlot = slot;
          foundLeague = l;
        }
      });
      if (foundSlot) {
        try {
          await loadSlot(parseInt(foundSlot, 10));
          return;
        } catch (e) {
          // Save not found or corrupted — show selection
          localStorage.removeItem(getSlotStorageKey(foundLeague));
        }
      }
      setShowSaveSelection(true);
    };
    initGame();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectTeam = async (team) => {
    setGameState(prev => ({ ...prev, userTeam: team.id }));
    await loadUserTeam(team.id);
    await loadGameData();
  };

  const handlePlayMatch = (match) => {
    setActiveMatch(match);
  };

  const handleSimulateSeason = async () => {
    if (mp2.sid) {
      const voted = await mpReady("season/simulate");
      if (!voted.fired) {
        showToast("En attente des autres joueurs…", "info");
        return;
      }
    } else {
      await API_CLIENT.post("/season/simulate");
    }
    await loadGameData();
    await loadUserTeam(gameState.userTeam);
    await loadSplitStatus(gameState.userTeam);
    showToast("Saison simulée! Les playoffs commencent.", "success");
  };

  const handleMatchComplete = async () => {
    setActiveMatch(null);
    await loadGameData();
    await loadUserTeam(gameState.userTeam);
    await loadSplitStatus(gameState.userTeam);
    showToast("Match terminé!", "success");
  };

  const handleMakeOffer = async (playerId, amount, years, salary, rosterRole, replacedPlayerId) => {
    try {
      const response = await API_CLIENT.post("/negotiations/offer", {
        player_id: playerId,
        offered_amount: amount,
        contract_years: years,
        offered_salary: salary,
        roster_role: rosterRole,
        ...(replacedPlayerId ? { player_to_swap_id: replacedPlayerId, list_replaced_player: true } : {}),
      });

      if (response.data.accepted) {
        await loadUserTeam(gameState.userTeam);
        await loadGameData();
        showToast("Transfert réussi!", "success");
      }

      return response.data;
    } catch (e) {
      console.error("Error making offer:", e);
      showToast("Erreur lors de l offre", "error");
      return { accepted: false, message: e.response?.data?.detail || "Erreur lors de l’offre." };
    }
  };

  const handleSwapPlayers = async (player1Id, player2Id) => {
    try {
      await API_CLIENT.post("/roster/swap", {
        player1_id: player1Id,
        player2_id: player2Id
      });
      await loadUserTeam(gameState.userTeam);
      showToast("Joueurs échangés!", "success");
    } catch (e) {
      console.error("Error swapping players:", e);
      showToast("Erreur lors du swap", "error");
    }
  };

  const handleApplyTraining = async (playerId, trainingType) => {
    try {
      const res = await API_CLIENT.post("/training/apply", {
        player_id: playerId,
        training_type: trainingType
      });
      await loadUserTeam(gameState.userTeam);
      showToast("Entraînement appliqué!", "success");
      return res.data;
    } catch (e) {
      const msg = e?.response?.data?.detail || "Erreur lors de l'entraînement";
      showToast(msg, "error");
      throw e;
    }
  };

  const handleSetTrainingPlan = async (playerId, trainingType) => {
    const res = await API_CLIENT.post("/training/set-plan", {
      player_id: playerId,
      training_type: trainingType
    });
    await loadUserTeam(gameState.userTeam);
    return res.data;
  };


  const handleSeasonStart = async () => {
    let aiTransfers = null;
    if (mp2.sid) {
      const voted = await mpReady("season/start");
      if (!voted.fired) {
        showToast("En attente des autres joueurs…", "info");
        return { fired: false, pending: true, ai_transfers: null };
      }
      aiTransfers = voted.result?.ai_transfers || [];
    } else {
      const res = await API_CLIENT.post("/season/start");
      aiTransfers = res.data?.ai_transfers || [];
    }
    setGameState(prev => ({ ...prev, phase: "regular" }));
    await loadGameData();
    if (gameState.userTeam) await loadUserTeam(gameState.userTeam);
    return { fired: true, pending: false, ai_transfers: aiTransfers };
  };

  const handleDraftComplete = (completedDraft) => {
    setShowDraft(false);
    setDraftCompleted(true);
    // MP versus-draft payload carries bans/picks keyed by side (1/2) with
    // a _mySide hint. Normalise to the solo shape (user_* / enemy_*) so the
    // rest of the pipeline (MatchSimulation → /match/simulate user_draft)
    // is unchanged.
    let normalised = completedDraft;
    if (completedDraft && (completedDraft.bans || completedDraft.picks)) {
      const mySide = completedDraft._mySide ?? 1;
      const oppSide = mySide === 1 ? 2 : 1;
      const ms = String(mySide);
      const os = String(oppSide);
      normalised = {
        ...completedDraft,
        user_bans:    completedDraft.bans?.[ms]  || completedDraft.bans?.[mySide]  || [],
        enemy_bans:   completedDraft.bans?.[os]  || completedDraft.bans?.[oppSide] || [],
        user_picks:  (completedDraft.picks?.[ms] || completedDraft.picks?.[mySide] || []),
        enemy_picks: (completedDraft.picks?.[os] || completedDraft.picks?.[oppSide] || []),
      };
    }
    setDraftState(normalised);
    setPvpDraftMatch(null);
    setMpDraftState(null);
    showToast("Draft terminée! Prêt à lancer le match!", "success");
  };

  // ── MP2 versus draft helpers ────────────────────────────────────────────────
  // Determine whether the currently active match is a PvP (both teams owned by
  // different humans in this session). Used to flip DraftSystem into MP mode.
  const isPvpMatch = React.useMemo(() => {
    if (!mp2.sid || !activeMatch) return false;
    if (pvpDraftMatch?.id === activeMatch.id) return true;
    const t1 = mp2Players.find(p => p.team_id === activeMatch.team1);
    const t2 = mp2Players.find(p => p.team_id === activeMatch.team2);
    return Boolean(t1 && t2 && t1.username !== t2.username);
  }, [mp2.sid, activeMatch, mp2Players, pvpDraftMatch]);

  // My side in the versus draft (1=blue/team1, 2=red/team2). Derived from the
  // streamed mpDraftState so it stays in sync across reconnects.
  const mpMySide = mpDraftState?._mySide ?? null;
  const mpMyTurn = Boolean(mpDraftState && !mpDraftState.completed
    && mpDraftState.current_side === mpMySide);
  const mpLabel = React.useMemo(() => {
    if (!mpDraftState) return null;
    if (mpDraftState.completed) return "Draft terminée";
    const kind = mpDraftState.current_action === "ban" ? "Ban" : "Pick";
    return mpMyTurn ? `À toi — ${kind}` : `Tour adverse — ${kind}`;
  }, [mpDraftState, mpMyTurn]);

  // Fetch the versus draft state (used on mount + on WS updates).
  const fetchMpDraft = useCallback(async () => {
    const request = ++draftRequest.current;
    if (!mp2.sid || !mp2.token) return;
    try {
      const res = await axios.get(`${API}/mp2/${mp2.sid}/draft`, {
        params: { token: mp2.token },
      });
      if (request === draftRequest.current) setMpDraftState(res.data || null);
    } catch (e) {
      console.warn("mp2 draft fetch failed:", e);
    }
  }, [mp2.sid, mp2.token]);

  useEffect(() => {
    if (!mp2.sid || !mp2.token) {
      resumedDraftRef.current = null;
      setMpDraftState(null);
      return;
    }
    fetchMpDraft();
    const handler = ({ detail }) => {
      if (detail?.event === "hello" || detail?.event === "mp_draft_update") fetchMpDraft();
    };
    window.addEventListener("mp2:session_event", handler);
    return () => window.removeEventListener("mp2:session_event", handler);
  }, [mp2.sid, mp2.token, fetchMpDraft]);

  useEffect(() => {
    if (!mp2.sid || !mpDraftState?._mySide) return;
    const match = ownMatch(schedule, mpDraftState.match_id, gameState.userTeam);
    if (!match) return;
    const key = mp2.sid + ":" + match.id;
    if (resumedDraftRef.current === key) return;
    resumedDraftRef.current = key;
    if (activeMatch?.id === match.id && (showDraft || draftCompleted)) return;
    setActiveMatch(match);
    setPvpDraftMatch(match);
    setShowDraft(true);
  }, [mp2.sid, mpDraftState, schedule, gameState.userTeam, activeMatch?.id, showDraft, draftCompleted]);

  // Kick off the shared draft for a PvP match (either player can start it).
  const startMpDraft = useCallback(async (matchId) => {
    if (!mp2.sid || !mp2.token) return;
    const request = ++draftRequest.current;
    try {
      const res = await axios.post(`${API}/mp2/${mp2.sid}/draft/start`, {
        token: mp2.token, match_id: matchId,
      });
      if (request === draftRequest.current) setMpDraftState(res.data || null);
    } catch (e) {
      showToast(e.response?.data?.detail || "Impossible de démarrer la draft.", "error");
      await fetchMpDraft();
    }
  }, [mp2.sid, mp2.token, fetchMpDraft]);

  // Called by <DraftSystem> in MP mode. Posts the action; state arrives via WS.
  const onMpDraftAction = useCallback(async (champion, action, position = null) => {
    if (!mp2.sid || !mp2.token) return;
    const request = ++draftRequest.current;
    try {
      const res = await axios.post(`${API}/mp2/${mp2.sid}/draft/action`, {
        token: mp2.token, action, champion, position,
      });
      if (request === draftRequest.current) setMpDraftState(res.data || null);
    } catch (e) {
      const msg = e?.response?.data?.detail || "Action draft refusée";
      showToast(msg, "error");
    }
  }, [mp2.sid, mp2.token]);

  // When a PvP draft opens, start/fetch the versus draft state and keep it
  // in sync with WS `mp_draft_update` broadcasts.
  useEffect(() => {
       if (!showDraft || !isPvpMatch) return;

   const match = pvpDraftMatch || activeMatch;
    if (!match?.id) return;

    // Keep the match metadata available to DraftSystem even when the opening
    // WS event was missed. This also makes a refresh/reconnect recoverable.
    if (!pvpDraftMatch || pvpDraftMatch.id !== match.id) {
      setPvpDraftMatch(match);
    }

    // First try to hydrate an already-running draft. If none exists, the
    // endpoint is idempotent and will initialise it for this PvP match.
    // Doing both makes the UI independent of WS delivery for initial state.
    startMpDraft(match.id);
  }, [showDraft, isPvpMatch, pvpDraftMatch, activeMatch, startMpDraft]);

  const playoffPvp = Boolean(mp2.sid && activePlayoffMatch &&
    [activePlayoffMatch.team1, activePlayoffMatch.team2].every(id => mp2Players.some(p => p.team_id === id)));

  if (showSaveSelection) {
    return (
      <TeamModalContext.Provider value={{ openTeam }}>
      <TeamLogosContext.Provider value={teamLogos}>
      <PlayerImagesContext.Provider value={playerImages}>
      <div className="hex-bg">
        <SaveSelectionPage
          onLoad={loadSlot}
          onNew={startNewSlot}
          onEnterSession={async () => {
            setShowSaveSelection(false);
            await loadGameData();
          }}
        />
      </div>
      </PlayerImagesContext.Provider>
      </TeamLogosContext.Provider>
      </TeamModalContext.Provider>
    );
  }

  if (!gameState.userTeam) {
    return (
      <TeamModalContext.Provider value={{ openTeam }}>
      <TeamLogosContext.Provider value={teamLogos}>
      <PlayerImagesContext.Provider value={playerImages}>
      <div className="hex-bg">
        <TeamPicker teams={teams} onSelectTeam={handleSelectTeam} league={gameState.league || "LEC"} />
      </div>
      </PlayerImagesContext.Provider>
      </TeamLogosContext.Provider>
      </TeamModalContext.Provider>
    );
  }

  return (
    <TeamModalContext.Provider value={{ openTeam }}>
    <TeamLogosContext.Provider value={teamLogos}>
    <PlayerImagesContext.Provider value={playerImages}>
    <div className="app-container">
      {mp2.sid && storageFailed && (
        <div role="alert" style={{position:"fixed",bottom:12,right:12,zIndex:11000,background:"#691936",color:"white",padding:12}}>
          Échec de la sauvegarde multijoueur. La partie reste en mémoire. Nouvelle tentative automatique.
        </div>
      )}
      {mp2.sid && !socket.connected && (
        <div role="status" style={{ position: "fixed", zIndex: 11000, top: 8, right: 12, padding: 10, background: "var(--bg-card, #121b2c)" }}>
          Connexion au multijoueur…{" "}
          <button type="button" className="btn-secondary" onClick={socket.retry}>Réessayer</button>
        </div>
      )}
      <Navigation teams={teams} champions={champions}
          onProfile={openProfile}
            onContinue={() => {
            leaveDetails();
              if (gameState.phase === "preseason") return setCurrentPage(currentPage === "negotiations" ? "dashboard" : "negotiations");
              if (splitStatus?.is_offseason) return loadSplitStatus(gameState.userTeam);
              const next = schedule.find(m => !m.played && [m.team1,m.team2].includes(gameState.userTeam));
              if (next) return handlePlayMatch(next);
              setCurrentPage("playoffs");
            }}
            continueLabel={gameState.phase === "preseason" ? (currentPage === "negotiations" ? "Bureau" : "Mercato") : "Continuer"}
        online={Boolean(mp2.sid && socket.connected)}
        latency={socket.latency}
        currentPage={currentPage}
          setCurrentPage={id => { leaveDetails(); setCurrentPage(id); }}
        userTeam={userTeamData}
        onChangeSave={goToSaveSelection}
        unreadInbox={unreadInbox}
      />

      <main className="main-content app-with-sidebar">
          <PageStack>
        <ErrorBoundary label="Erreur dans la page">
        {currentPage === "dashboard" && userTeamData && (
          <Dashboard
                season={gameState.season} navigate={setCurrentPage} unread={unreadInbox}
            userTeam={userTeamData}
            schedule={schedule}
            standings={standings}
            splitStatus={splitStatus}
            phase={gameState.phase}
            patchLabel={gameState.patchLabel}
            playoffsData={playoffBracket}
            onPlayMatch={handlePlayMatch}
            onPlayPlayoffMatch={(m) => setActivePlayoffMatch(m)}
            onSeasonStart={handleSeasonStart}
          />
        )}

        {currentPage === "roster" && userTeamData && (
          <RosterPage
            phase={gameState.phase}
            refresh={loadGameData}
            userTeam={userTeamData}
            onSwapPlayers={handleSwapPlayers}
          />
        )}

        {currentPage === "negotiations" && userTeamData && (
          <NegotiationsPage
              navigate={setCurrentPage}
            userTeam={userTeamData}
            teams={teams}
            phase={gameState.phase}
            onMakeOffer={handleMakeOffer}
            focusedOffer={focusedOffer}
            onSeasonStart={handleSeasonStart}
            mpReady={mpReady}
            onPendingResolved={async () => {
              if (gameState.userTeam) await loadUserTeam(gameState.userTeam);
              await loadGameData();
              const request = gameRequest.current;
              API_CLIENT.get("/inbox").then(r => { if (request === gameRequest.current) setUnreadInbox(r.data.unread_total || 0); }).catch(() => {});
            }}
          />
        )}

        {currentPage === "training" && userTeamData && (
          <TrainingPage userTeam={userTeamData} />
        )}

        {currentPage === "schedule" && userTeamData && (
          <SchedulePage onPlay={gameState.phase==="regular" ? handlePlayMatch : null}
            schedule={schedule}
            teams={teams}
            userTeam={userTeamData}
            onSimulateSeason={handleSimulateSeason}
          />
        )}

        {currentPage === "standings" && userTeamData && (
          <StandingsPage schedule={schedule}
            standings={standings}
            userTeam={userTeamData}
          />
        )}

        {currentPage === "playoffs" && userTeamData && (
          <PlayoffsPage standings={standings}
            sharedBracket={mp2.sid ? playoffBracket : null}
            key={playoffsRefreshKey}
            userTeam={userTeamData}
            showToast={showToast}
            onSplitEnd={() => loadSplitStatus(gameState.userTeam)}
            onPlayPlayoffMatch={(m) => setActivePlayoffMatch(m)}
            onSimulateSeason={handleSimulateSeason}
            league={gameState.league || "LEC"}
          />
        )}

        {currentPage === "tactics" && userTeamData && (
          <TacticsPage
            userTeam={userTeamData}
            players={null}
            teams={teams}
            nextMatch={
              schedule.find(m => !m.played && (m.team1 === userTeamData.id || m.team2 === userTeamData.id)) ||
              (playoffBracket?.matches || []).find(m => !m.completed && (m.team1 === userTeamData.id || m.team2 === userTeamData.id)) ||
              null
            }
          />
        )}

        {currentPage === "stats" && <StatsPage standings={standings} userTeam={userTeamData} schedule={schedule} />}

        {currentPage === "history" && <HistoryPage userTeam={userTeamData} showToast={showToast} />}

        {currentPage === "scouting" && userTeamData && (
          <ScoutingPage
            userTeam={userTeamData}
            focusedProspect={focusedProspect}
            onReportCreated={() => API_CLIENT.get("/inbox")
              .then(response => setUnreadInbox(response.data.unread_total || 0)).catch(() => {})}
            onSignPlayer={async () => {
              await loadUserTeam(gameState.userTeam);
              await loadGameData();
              showToast("Joueur recruté!", "success");
            }}
          />
        )}

        {currentPage === "inbox" && (
          <InboxPage onUnreadChange={setUnreadInbox} onNavigate={(page, itemId) => {
            setFocusedOffer(page === "negotiations" ? itemId : null);
            setFocusedProspect(page === "scouting" ? itemId : null);
            setCurrentPage(page);
          }} />
        )}

        {currentPage === "finances" && userTeamData && (
          <FinancesPage userTeam={userTeamData} showToast={showToast} />
        )}
        {profiles.map(({ player, champion, team }, index) => {
          const close = () => setProfiles(stack => stack.slice(0, index));
          if (player) return <PlayerDetailModal key={index} player={player} onClose={close} />;
          if (champion) return <ChampionProfile key={index} champion={champion} split="current" initialSource="save" onClose={close} />;
          return <TeamDetailModal key={index} team={team} onClose={close} />;
        })}
          </ErrorBoundary>
          </PageStack>
      </main>

      <ErrorBoundary label="Erreur dans la simulation">
      <AnimatePresence>
        {activeMatch && !showDraft && (
          <MatchSimulation
            match={activeMatch}
            userTeam={userTeamData}
            teams={teams}
            onClose={() => {
              handleMatchComplete(activeMatch?.id);
              setDraftCompleted(false);
              setDraftState(null);
            }}
            onStartDraft={() => setShowDraft(true)}
            draftCompleted={draftCompleted}
            draftState={draftState}
            mpActive={!!mp2.sid}
            mpPlayers={mp2Players}
            mpReady={mpReady}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showDraft && (
          isPvpMatch ? (
            <DraftSystem
              champions={champions}
              onComplete={handleDraftComplete}
              onCancel={() => setShowDraft(false)}
              onMpAction={onMpDraftAction}
              mpDraftState={mpDraftState?.match_id === activeMatch?.id ? mpDraftState : null}
              mpMyTurn={mpMyTurn}
              mpLabel={mpLabel}
              mpSessionId={mp2.sid}
              mpMatchId={pvpDraftMatch?.id}
              mpToken={mp2.token}
            />
          ) : (
            <DraftSystem
              champions={champions}
              matchId={activeMatch?.id}
              onComplete={handleDraftComplete}
              onCancel={() => setShowDraft(false)}
            />
          )
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {activePlayoffMatch && (
          <PlayoffSeriesModal
            match={activePlayoffMatch}
            latestMatch={playoffBracket?.matches?.find(m => m.id === activePlayoffMatch.id)}
            pvp={playoffPvp ? { startMpDraft, onMpDraftAction, mpMyTurn, mpLabel,
              draft: mpDraftState?.match_id === activePlayoffMatch.id ? mpDraftState : null,
              sid: mp2.sid, token: mp2.token } : null}
            userTeam={userTeamData}
            teams={teams}
            champions={champions}
            showToast={showToast}
            onClose={async () => {
              setActivePlayoffMatch(null);
              setPlayoffsRefreshKey(k => k + 1);
              await loadGameData();
              await loadUserTeam(gameState.userTeam);
              await loadSplitStatus(gameState.userTeam);
            }}
            onSplitEnd={async () => {
              setActivePlayoffMatch(null);
              await loadSplitStatus(gameState.userTeam);
            }}
          />
        )}
      </AnimatePresence>

      {/* International Tournament — shown after playoffs, before split end */}
      <AnimatePresence>
        {showInternational && !activePlayoffMatch && (
          <InternationalModal
            userTeam={userTeamData}
            champions={champions}
            onComplete={() => {
              setShowInternational(false);
              setShowSplitEnd(true);
            }}
          />
        )}
      </AnimatePresence>

      </ErrorBoundary>

      {/* Split End Overlay — shown when playoffs finish */}
      <AnimatePresence>
        {showSplitEnd && splitStatus && (
          <SplitEndOverlay
            splitStatus={splitStatus}
            userTeam={userTeamData}
            onNextSplit={handleNextSplit}
            onChangeTeam={mp2.sid ? null : handleChangeTeam}
          />
        )}
      </AnimatePresence>

    </div>
    </PlayerImagesContext.Provider>
    </TeamLogosContext.Provider>
    </TeamModalContext.Provider>
  );
}

export default App;
