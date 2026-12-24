import React, { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Lightning, Check, Star, Globe } from "@phosphor-icons/react";
import { API_CLIENT, PlayerImagesContext, toFlag, formatMoney } from "../shared";
import PlayerDetailModal from "./PlayerDetailModal";
import { ATTRIBUTE_LABELS, AttributeComparison } from "./PlayerAttributes";

const MAJOR_LEAGUES = ["LEC", "LCK", "LPL", "LCS", "CBLOL"];
const LEAGUE_COLORS = {
  LEC:   "#0ac8b9",
  LCK:   "#c89b3c",
  LPL:   "#e84057",
  LCS:   "#1e90ff",
  CBLOL: "#00c853",
};
const LEAGUE_FLAGS = { LEC: "🇪🇺", LCK: "🇰🇷", LPL: "🇨🇳", LCS: "🇺🇸", CBLOL: "🇧🇷" };
const SOURCE_LABELS = {
  catalogue: "Catalogue compétitif",
  generated: "Prospect généré par le jeu",
  unknown: "Origine non renseignée",
};

const ScoutingPage = ({ userTeam, onSignPlayer, onReportCreated, focusedProspect }) => {
  const playerImages = React.useContext(PlayerImagesContext);
  const [allPlayers, setAllPlayers] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [positionFilter, setPositionFilter] = useState("ALL");
  const [replacementMode, setReplacementMode] = useState("");
  const [replacements, setReplacements] = useState(null);
  const [majorLeague, setMajorLeague] = useState("ALL");
  const [subLeagueFilter, setSubLeagueFilter] = useState("ALL");
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [detailId, setDetailId] = useState(null);

  useEffect(() => {
    if (!detailId) return;
    let active = true;
    setSignError("");
    setReportFeedback("");
    API_CLIENT.get("/scouting/all", { params: { player_id: detailId } })
      .then(({ data }) => {
        if (!active) return;
        if (data.length) setSelectedPlayer(data[0]);
        else setWatchError("Ce joueur n’est plus disponible.");
      })
      .catch(() => { if (active) setWatchError("Impossible de charger cette fiche."); })
      .finally(() => { if (active) setDetailId(null); });
    return () => { active = false; };
  }, [detailId]);
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState("rating");
  const [sortDir, setSortDir] = useState("desc");
  const [activeLeague, setActiveLeague] = useState("LEC");
  const [watchlist, setWatchlist] = useState([]);
  const [watchOnly, setWatchOnly] = useState(false);
  const [watchPending, setWatchPending] = useState(false);
  const [watchError, setWatchError] = useState("");
  const [signError, setSignError] = useState("");
  const [affordableOnly, setAffordableOnly] = useState(false);
  const [upgradeOnly, setUpgradeOnly] = useState(false);
  const [origin, setOrigin] = useState("all");
  const [signing, setSigning] = useState(false);
  const [reportPending, setReportPending] = useState(false);
  const [reportFeedback, setReportFeedback] = useState("");
  const starters = useMemo(() => new Map(
    (userTeam.players || []).filter(player => player.is_starter).map(player => [player.position, player])
  ), [userTeam.players]);

  useEffect(() => {
    setReplacements(null);
    if (!replacementMode || positionFilter === "ALL") return;
    let active = true;
    API_CLIENT.get("/scouting/replacements", { params: { position: positionFilter, mode: replacementMode } })
      .then(({ data }) => { if (active) setReplacements(data); })
      .catch(() => { if (active) setReplacements({ error: true, players: [] }); });
    return () => { active = false; };
  }, [positionFilter, replacementMode, userTeam.players]);

  useEffect(() => {
    if (!focusedProspect || !allPlayers.length) return;
    if (allPlayers.some(player => player.id === focusedProspect)) setDetailId(focusedProspect);
  }, [focusedProspect, allPlayers]);

  useEffect(() => {
    API_CLIENT.get("/game/state")
      .then(r => setActiveLeague(r.data.league || "LEC"))
      .catch(() => {});
    loadPlayers();
    API_CLIENT.get("/scouting/watchlist")
      .then(({ data }) => setWatchlist(data))
      .catch(() => setWatchError("Impossible de charger la liste de suivi."));
  }, []);

  const toggleWatch = async (player) => {
    setWatchPending(true);
    setWatchError("");
    try {
      const { data } = await API_CLIENT.put(`/scouting/watchlist/${encodeURIComponent(player.id)}`, null, {
        params: { followed: !watchlist.includes(player.id) },
      });
      setWatchlist(data);
    } catch {
      setWatchError("Impossible de modifier la liste de suivi.");
    } finally {
      setWatchPending(false);
    }
  };

  const loadPlayers = async () => {
    try {
      const response = await API_CLIENT.get("/scouting/all", { params: { summary: true } });
      setAllPlayers(response.data);
    } catch (e) {
      console.error("Error loading scouting players:", e);
    } finally {
      setLoading(false);
    }
  };

  const handleSign = async (player) => {
    setSignError("");
    setSigning(true);
    try {
      const response = await API_CLIENT.post("/scouting/sign", {
        player_id: player.id,
        offered_salary: player.asking_salary
      });
      if (response.data.success) {
        setAllPlayers(prev => prev.filter(p => p.id !== player.id));
        setSelectedPlayer(null);
        onSignPlayer && onSignPlayer(response.data.player);
      }
    } catch (e) {
      setSignError(e.response?.data?.detail || "Impossible de recruter ce joueur.");
    } finally {
      setSigning(false);
    }
  };

  const requestReport = async (player) => {
    setReportPending(true);
    setReportFeedback("");
    try {
      const { data } = await API_CLIENT.post(`/scouting/reports/${encodeURIComponent(player.id)}`);
      setReportFeedback(data.created ? "Rapport envoyé dans ta boîte mail." : "Ce rapport est déjà dans ta boîte mail.");
      onReportCreated?.();
    } catch (error) {
      setReportFeedback(error.response?.data?.detail || "Impossible de créer le rapport.");
    } finally {
      setReportPending(false);
    }
  };

  const trial = async player => {
    setReportPending(true);
    setReportFeedback("");
    try {
      const { data } = await API_CLIENT.post(`/scouting/trials/${encodeURIComponent(player.id)}`);
      setReportFeedback(`Essai contre ${data.opponent} · ${data.won ? "Victoire" : "Défaite"} · ${data.champion} · ${data.kda.join("/")}`);
      onReportCreated?.();
    } catch (error) {
      setReportFeedback(error.response?.data?.detail || "Essai indisponible.");
    } finally {
      setReportPending(false);
    }
  };

  const handleSort = (col) => {
    if (sortBy === col) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortBy(col); setSortDir("desc"); }
  };

  // Sub-leagues available for the selected major league
  const subLeagues = useMemo(() => {
    const base = majorLeague === "ALL"
      ? allPlayers
      : allPlayers.filter(p => p.scouting_for === majorLeague);
    const leagues = [...new Set(base.map(p => p.league).filter(Boolean))].sort();
    return ["ALL", ...leagues];
  }, [allPlayers, majorLeague]);

  // Reset sub-league when major changes
  const handleMajorLeague = (ml) => {
    setMajorLeague(ml);
    setSubLeagueFilter("ALL");
  };

  const filteredPlayers = useMemo(() => {
    const normalize = value => String(value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
    const term = normalize(searchTerm.trim());
    let list = allPlayers.filter(p => {
      if (positionFilter !== "ALL" && p.position !== positionFilter) return false;
      if (majorLeague !== "ALL" && p.scouting_for !== majorLeague) return false;
      if (subLeagueFilter !== "ALL" && p.league !== subLeagueFilter) return false;
      if (term && ![p.name, p.current_team, p.league, ...(p.nationalities || [])]
        .some(value => normalize(value).includes(term))) return false;
      if (watchOnly && !watchlist.includes(p.id)) return false;
      if (origin !== "all" && (p.scouting_evidence?.source || "unknown") !== origin) return false;
      if (affordableOnly && p.budget_required > userTeam.budget) return false;
      const starter = starters.get(p.position);
      if (upgradeOnly && starter && p.rating <= starter.rating) return false;
      return true;
    });
    if (replacementMode && positionFilter !== "ALL") {
      const byId = new Map(list.map(player => [player.id, player]));
      return (replacements?.players || []).filter(entry => byId.has(entry.id))
        .map(entry => ({ ...byId.get(entry.id), replacement: entry }));
    }
    return [...list].sort((a, b) => {
      const va = a[sortBy] ?? 0, vb = b[sortBy] ?? 0;
      if (sortBy === "potential") {
        return (sortDir === "asc" ? 1 : -1) * (a.potential_range[0] - b.potential_range[0]
          || a.potential_range[1] - b.potential_range[1]);
      }
      return (sortDir === "asc" ? va - vb : vb - va) || a.name.localeCompare(b.name);
    });
  }, [allPlayers, searchTerm, positionFilter, majorLeague, subLeagueFilter, sortBy, sortDir,
    watchOnly, watchlist, affordableOnly, upgradeOnly, starters, userTeam.budget, origin, replacementMode, replacements]);

  const [page,setPage] = useState(0);
  const [preview,setPreview] = useState(null);
  useEffect(() => { setPage(0); setPreview(null); }, [searchTerm,positionFilter,majorLeague,subLeagueFilter,sortBy,sortDir,watchOnly,affordableOnly,upgradeOnly,origin,replacementMode]);
  const pages = Math.ceil(filteredPlayers.length/10);
  const index = Math.max(0,Math.min(page,pages-1));
  const visible = filteredPlayers.slice(index*10,index*10+10);
  const candidate = visible.find(p => p.id === preview) || visible[0];
  const incumbent = starters.get(candidate?.position);
  const [detail,setDetail] = useState(null);
  const candidateId = candidate?.id;
  useEffect(() => {
    if (!candidateId) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      API_CLIENT.get("/scouting/all", {params:{player_id:candidateId},signal:controller.signal})
        .then(({data}) => { if (!controller.signal.aborted) setDetail(data[0]); })
        .catch(() => { if (!controller.signal.aborted) setDetail(null); });
    },180);
    return () => { clearTimeout(timer); controller.abort(); };
  },[candidateId]);
  const getPotentialColor = (potential) => {
    if (potential >= 90) return "var(--success)";
    if (potential >= 80) return "var(--amber)";
    return "var(--text-2)";
  };

  if (loading) {
    return (
      <div style={{ textAlign: "center", padding: 60 }}>
        <Lightning size={48} style={{ color: "var(--amber)" }} />
        <p>Chargement des talents...</p>
      </div>
    );
  }

  const cols = [
    { key: null,             label: "Joueur",     sortable: false },
    { key: "position",       label: "Pos",        sortable: false },
    { key: "age",            label: "Âge",        sortable: true  },
    { key: "rating",         label: "Note", sortable: true },
    { key: "potential",      label: "Potentiel",  sortable: true  },
    { key: "league",         label: "Ligue",      sortable: false },
    { key: "asking_price", label: "Coût",       sortable: true  },
  ];

  const SortIcon = ({ col }) => {
    if (!col.sortable) return null;
    if (sortBy !== col.key) return <span style={{ marginLeft: 4, opacity: 0.3 }}>↕</span>;
    return <span style={{ marginLeft: 4, color: "var(--accent)" }}>{sortDir === "asc" ? "↑" : "↓"}</span>;
  };

  return (
    <div className="animate-slide-up">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
        <div>
          <h2 className="font-heading" style={{ fontSize: 32, marginBottom: 4 }}>
            Scouting
          </h2>
          <p style={{ color: "var(--text-2)", fontSize: 13 }}>
            {allPlayers.length} joueurs disponibles · Les joueurs internationaux coûtent 2× plus cher
          </p>

        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 12px", background: "var(--surface-1)", borderRadius: "var(--radius-sm)", fontSize: 12 }}>
          <Globe size={14} style={{ color: "var(--text-2)" }} />
          <span style={{ color: "var(--text-2)" }}>Ligue active :</span>
          <span style={{ fontWeight: 700, color: LEAGUE_COLORS[activeLeague] || "var(--accent)" }}>{activeLeague}</span>
        </div>
      </div>


      <div className="v-columns">
        <div className="v-stack">
          <div className="v-panel" style={{padding:14}}>
            <details style={{marginBottom:12}}><summary>Filtres avancés · Régions et budget</summary>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 8 }}>
            <label><input type="checkbox" checked={affordableOnly}
              onChange={event => setAffordableOnly(event.target.checked)} /> Dans mon budget</label>
            <label><input type="checkbox" checked={upgradeOnly}
              onChange={event => setUpgradeOnly(event.target.checked)} /> Renforts selon la note ou poste vacant</label>
            <label>Origine{" "}
              <select value={origin} onChange={event => setOrigin(event.target.value)}>
                <option value="all">Toutes</option>
                {Object.entries(SOURCE_LABELS).map(([source, label]) => <option value={source} key={source}>{label}</option>)}
              </select>
            </label>
          </div>
      {/* Major league tabs */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16, borderBottom: "1px solid var(--border)", paddingBottom: 12 }}>
        <button
          className={majorLeague === "ALL" ? "btn-primary" : "btn-secondary"}
          onClick={() => handleMajorLeague("ALL")}
          style={{ padding: "6px 14px", fontSize: 12 }}
        >
          Toutes
        </button>
        {MAJOR_LEAGUES.map(ml => {
          const isActive = ml === activeLeague;
          const color = LEAGUE_COLORS[ml];
          const isSelected = majorLeague === ml;
          return (
            <button
              key={ml}
              onClick={() => handleMajorLeague(ml)}
              style={{
                padding: "6px 14px", fontSize: 12, fontWeight: 700,
                border: `1px solid ${isSelected ? color : "var(--border)"}`,
                background: isSelected ? `${color}22` : "var(--surface-1)",
                color: isSelected ? color : "var(--text-2)",
                borderRadius: "var(--radius-xs)", cursor: "pointer",
                transition: "all 0.15s ease"
              }}
            >
              {LEAGUE_FLAGS[ml]} {ml}
              {isActive && <span style={{ marginLeft: 6, fontSize: 9, background: color, color: "#000", borderRadius: "var(--radius-xs)", padding: "1px 4px" }}>HOME</span>}
            </button>
          );
        })}
      </div>
            </details>
          <label>
            <input type="checkbox" checked={watchOnly} onChange={event => setWatchOnly(event.target.checked)} />
            Joueurs suivis
          </label>
          {watchError && <p role="alert">{watchError}</p>}
      <div style={{ marginBottom: 16, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <input
          type="text"
          aria-label="Rechercher par joueur, équipe, ligue ou code pays"
          placeholder="Joueur, équipe, ligue, code pays"
          value={searchTerm}
          onChange={e => setSearchTerm(e.target.value)}
          style={{
            background: "var(--surface-1)", border: "1px solid var(--border)",
            padding: "10px 14px", color: "var(--text-1)", borderRadius: "var(--radius-xs)", width: 220
          }}
        />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {["ALL", "TOP", "JUNGLE", "MID", "ADC", "SUPPORT"].map(pos => (
            <button key={pos}
              className={positionFilter === pos ? "btn-primary" : "btn-secondary"}
              onClick={() => setPositionFilter(pos)}
              style={{ padding: "6px 10px", fontSize: 11 }}
            >
              {pos === "ALL" ? "Tous" : pos}
            </button>
          ))}
        </div>
      </div>

      {/* Sub-league filter (only when major league is selected) */}
      <label style={{ display: "block", marginBottom: 10 }}>Comparaison au titulaire {" "}
        <select value={replacementMode} onChange={event => setReplacementMode(event.target.value)}>
          <option value="">Tous les prospects</option><option value="similar">Profil similaire</option>
          <option value="gap">Combler les points faibles du titulaire</option>
          <option value="lane">Domination en lane et farm</option>
          <option value="teamfight">Combat et survie</option>
          <option value="vision">Vision et survie</option>
          <option value="flex">Polyvalence et régularité</option>
        </select>
      </label>
      {replacementMode && <p role="status" style={{ marginBottom: 10 }}>
        {positionFilter === "ALL" ? "Choisis le poste à comparer." : replacements?.error ? "Comparaison indisponible."
          : !replacements ? "Comparaison des profils…" : replacements.incumbent
            ? `Comparaison avec ${replacements.incumbent}. Prospects à portée du budget en premier.` : "Aucun titulaire à ce poste."}
      </p>}
      {majorLeague !== "ALL" && subLeagues.length > 2 && (
        <div style={{ display: "flex", gap: 6, marginBottom: 16, flexWrap: "wrap" }}>
          {subLeagues.map(sl => (
            <button key={sl}
              onClick={() => setSubLeagueFilter(sl)}
              style={{
                padding: "4px 10px", fontSize: 11, borderRadius: 2, cursor: "pointer",
                border: `1px solid ${subLeagueFilter === sl ? LEAGUE_COLORS[majorLeague] : "var(--border)"}`,
                background: subLeagueFilter === sl ? `${LEAGUE_COLORS[majorLeague]}22` : "var(--surface-1)",
                color: subLeagueFilter === sl ? LEAGUE_COLORS[majorLeague] : "var(--text-2)",
                borderRadius: "var(--radius-xs)",
              }}
            >
              {sl === "ALL" ? "Toutes sous-ligues" : sl}
            </button>
          ))}
        </div>
      )}

      </div>

      <div className="card scouting-table" role="region" aria-label="Liste des joueurs à observer" tabIndex={0}>
        <div className="scouting-table-row scouting-table-heading">
          {cols.map(col => (
            <button type="button" disabled={!col.sortable} key={col.label}
              onClick={col.sortable ? () => handleSort(col.key) : undefined}
              style={{ cursor: col.sortable ? "pointer" : "default", userSelect: "none", display: "flex", alignItems: "center" }}
            >
              {col.label}<SortIcon col={col} />
            </button>
          ))}
        </div>

        {filteredPlayers.length === 0 ? (
          <div style={{ padding: "32px 16px", textAlign: "center", color: "var(--text-2)" }}>
            Aucun joueur trouvé
          </div>
        ) : visible.map(player => {
          const imgUrl = playerImages[player.name.toLowerCase()];
          const isIntl = player.international;
          const leagueColor = LEAGUE_COLORS[player.scouting_for] || "var(--text-2)";
          const displayCost = player.asking_price;

          return (
            <motion.div key={player.id} className="scouting-table-row scouting-table-player"
              style={{
                background: candidate?.id === player.id ? "var(--accent-dim)" : undefined,
                borderLeft: isIntl ? `2px solid ${leagueColor}` : "2px solid transparent"
              }}
              whileHover={{ background: "var(--surface-2)" }}
              onClick={() => setPreview(player.id)} onFocus={() => setPreview(player.id)}
            >
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <button type="button" className="btn-secondary" disabled={watchPending}
                  aria-label={`Suivre ${player.name}`} aria-pressed={watchlist.includes(player.id)}
                  onClick={event => { event.stopPropagation(); toggleWatch(player); }}>
                  <Star size={15} weight={watchlist.includes(player.id) ? "fill" : "regular"} />
                </button>
                  <span className="v-face">{player.name.slice(0,2).toUpperCase()}
                    {imgUrl && <img loading="lazy" alt="" src={imgUrl} onError={e => {e.currentTarget.hidden=true;}}/>}
                  </span>
                <span>
                  <button type="button" style={{ background: "none", color: "inherit", padding: 0, border: 0, fontWeight: 600 }}
                    onClick={() => setDetailId(player.id)} aria-label={`Fiche de ${player.name}`}>{player.name}{detailId === player.id ? "…" : ""}</button>
                  {player.replacement && <small style={{ display: "block" }}>
                    {player.replacement.games} p. · {Object.entries(player.replacement.differences)
                      .filter(([, gap]) => gap !== 0).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3)
                      .map(([key, gap]) => `${ATTRIBUTE_LABELS[key]} ${gap > 0 ? "+" : ""}${gap}`).join(" · ") || "Profil proche"}
                  </small>}
                  {player.nationalities?.length > 0 && <span style={{ fontSize: 14, marginLeft: 6 }}
                    title={player.nationalities.join(", ")}>{player.nationalities.map(toFlag).join(" ")}</span>}
                </span>
              </span>
              <span className={"pos-badge pos-" + player.position} style={{ fontSize: 10 }}>{player.position}</span>
              <span className="font-stats" title={player.scouting_evidence?.source === "catalogue" ? "Âge estimé dans le jeu" : undefined}>
                {player.age == null ? "—" : (player.scouting_evidence?.source === "catalogue" ? "≈ " : "") + player.age}
              </span>
              <span className="font-stats" style={{ fontWeight: 700, color: "var(--accent)" }}
                title={player.attribute_profile?.opponent_games ? `Note brute ${player.attribute_profile.rating_raw} · correction adversaires ${player.attribute_profile.opponent_adjustment}` : undefined}>
                {player.rating}
              </span>
              <span className="font-stats" style={{ fontWeight: 700, color: getPotentialColor(player.potential_range[0]) }}>
                {player.potential_range.join("–")}
              </span>
              <span style={{ fontSize: 11 }}>
                <span style={{ color: leagueColor, fontWeight: 700, fontSize: 10 }}>{player.scouting_for}</span>
                <span style={{ color: "var(--text-2)", marginLeft: 4 }}>{player.league}</span>
              </span>
              <span style={{ display: "flex", flexDirection: "column" }}>
                <span className="font-stats" style={{ color: isIntl ? "var(--amber)" : "var(--text-2)", fontWeight: isIntl ? 700 : 400 }}>
                  {formatMoney(displayCost)}
                </span>
                {isIntl && <span style={{ fontSize: 9, color: leagueColor }}>intl ×2</span>}
              </span>
            </motion.div>
          );
        })}
      </div>
      <div className="v-head">
        <b>{filteredPlayers.length} joueurs</b>
        {pages > 1 && <div className="v-row"><button className="btn-secondary" aria-label="Page précédente" disabled={!index} onClick={() => setPage(index-1)}>←</button>
          <span aria-live="polite">Page {index+1} / {pages}</span>
          <button className="btn-secondary" aria-label="Page suivante" disabled={index+1 >= pages} onClick={() => setPage(index+1)}>→</button></div>}
      </div>
      </div>
      {candidate && <aside className="v-panel v-prospect">
        <div className="v-head">
          <div><span className={"pos-badge pos-"+candidate.position}>{candidate.position}</span>
            <h3 style={{fontSize:24}}>{candidate.name}</h3><span className="v-sub">{candidate.current_team} · {candidate.league}</span></div>
          <strong style={{fontSize:32,color:"var(--accent)"}}>{candidate.rating}<small className="v-sub"> / 100</small></strong>
        </div>
        <div style={{padding:18}}>
          <h3>{incumbent ? "Face à "+incumbent.name+" · "+incumbent.rating : "Poste vacant"}</h3>
          {detail?.id===candidate.id && incumbent && <>
            <AttributeComparison player={detail} starter={incumbent}/>
            {Object.entries(ATTRIBUTE_LABELS).map(([key,label]) => {
              const own = incumbent.attribute_profile?.attributes?.[key]?.value;
              const value = detail.attribute_profile?.attributes?.[key]?.value;
              if (value==null || own==null) return null;
              return <div key={key} className="v-row" style={{marginTop:8,fontSize:13}}>
                <b style={{color:"var(--accent)"}}>{value}</b>{label}<b style={{color:"var(--amber)"}}>{own}</b>
              </div>;
            })}
          </>}
        </div>
        <div className="v-row">Indemnité <b>{candidate.asking_price==null?"—":formatMoney(candidate.asking_price)+" €"}</b></div>
        <div className="v-stack" style={{padding:18}}>
          <button className="btn-primary" disabled={watchPending} onClick={() => toggleWatch(candidate)}>
            {watchlist.includes(candidate.id)?"Ne plus suivre":"Suivre ce joueur"}</button>
          <button className="btn-secondary" onClick={() => setDetailId(candidate.id)}>Fiche et rapport →</button>
        </div>
      </aside>}
      </div>
      <AnimatePresence>
        {selectedPlayer && (() => {
          const sp = selectedPlayer;
          const displayCost = sp.asking_price;
          const canAfford = sp.budget_required <= userTeam.budget;
          const starter = starters.get(sp.position);
          const delta = starter ? sp.rating - starter.rating : null;
          const evidence = sp.scouting_evidence || { source: "unknown" };
          const leagueColor = LEAGUE_COLORS[sp.scouting_for] || "var(--accent)";
          return (
            <PlayerDetailModal
              player={sp}
              onClose={() => setSelectedPlayer(null)}
              actions={
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {sp.international && (
                    <div style={{ padding: "8px 12px", background: `${leagueColor}18`, border: `1px solid ${leagueColor}55`, borderRadius: "var(--radius-xs)", fontSize: 12, color: leagueColor }}>
                      <strong>Joueur international</strong> ({sp.scouting_for}) — coût ×2 : {formatMoney(displayCost)} EUR
                    </div>
                  )}
                  <section aria-label="Comparaison avec le titulaire">
                    <strong>{starter ? `Face à ${starter.name} (${starter.rating})` : "Aucun titulaire à ce poste"}</strong>
                    <p>Note de jeu {sp.rating} · Potentiel estimé {sp.potential_range?.join("–") ?? "inconnu"}
                      {delta !== null && ` · Écart ${delta >= 0 ? "+" : ""}${delta}`}</p>
                    <p>Observation · {sp.observed_weeks || 0}/3 semaines. Demander un rapport lance le suivi.</p>
                    <AttributeComparison player={sp} starter={starter} />
                    {[["Ce split", sp.reserve_stats], ["Split précédent", sp.previous_reserve_stats]].map(([label, row]) =>
                      row && <p key={label}>Réserve simulée · {label} · {row.wins} V en {row.games} manches · K/D/A cumulé {row.kills}/{row.deaths}/{row.assists}</p>)}
                    {sp.attribute_profile && <p>Note calculée sur {sp.attribute_profile.games} parties · {sp.attribute_profile.source}</p>}
                  </section>
                  <p>{SOURCE_LABELS[evidence.source]}
                    {evidence.source === "catalogue" && sp.age != null && " · Âge estimé dans le jeu"}
                    {evidence.season && ` · ${evidence.league} ${evidence.season}`}
                    {evidence.games != null && ` · ${evidence.games} matchs dans l’échantillon`}
                  </p>
                  <p>{sp.nationalities?.length
                    ? `Nationalité : ${sp.nationalities.map(code => `${toFlag(code)} ${code}`).join(" / ")}`
                    : "Nationalité non renseignée"}
                    {sp.nationality_source && <> · <a href={sp.nationality_source} target="_blank" rel="noreferrer">Source</a></>}
                  </p>
                  <div>
                    <p>Indemnité {formatMoney(displayCost)} · Salaire {formatMoney(sp.asking_salary)}/an</p>
                    <p>Coût sur 2 ans {formatMoney(sp.contract_total)} · Trésorerie requise {formatMoney(sp.budget_required)}</p>
                    <p>La trésorerie requise inclut l’indemnité, les offres en cours et la moitié des salaires annuels, recrue comprise. Seule l’indemnité est débitée à la signature.</p>
                  </div>
                  <button type="button" className="btn-secondary" disabled={reportPending}
                    onClick={() => requestReport(sp)}>Recevoir un rapport</button>
                  <button type="button" className="btn-secondary" disabled={reportPending}
                    onClick={() => trial(sp)}>Essai en scrim · 1 par semaine</button>
                  {reportFeedback && <p role="status">{reportFeedback}</p>}
                  {sp.age != null && sp.age <= 22 && <p>Cette recrue rejoint l’académie jusqu’à sa titularisation.</p>}
                  {signError && <p role="alert">{signError}</p>}
                  <button
                    className="btn-primary"
                    style={{ width: "100%", opacity: canAfford ? 1 : 0.5 }}
                    onClick={() => handleSign(sp)}
                    disabled={!canAfford || signing}
                    data-testid="sign-player-btn"
                  >
                    <Check size={18} style={{ marginRight: 8 }} />
                    {canAfford ? "Recruter ce joueur" : "Budget insuffisant"}
                  </button>
                </div>
              }
            />
          );
        })()}
      </AnimatePresence>
    </div>
  );
};

export default ScoutingPage;
