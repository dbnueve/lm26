import React, { useState, useEffect, useMemo } from "react";
import { ChartLine } from "@phosphor-icons/react";
import { API_CLIENT } from "../shared";
import { AttributeComparison, ATTRIBUTE_LABELS } from "./PlayerAttributes";
import MatchupStats from "./MatchupStats";
import ChampionProfile from "./ChampionProfile";

// ── Tier calculation ──────────────────────────────────────────────────────────
// Présence = driver principal (champion contesté = méta)
// WR = modificateur ±1 tier, atténué si peu de picks (confidence)
const getTier = (champ) => {
  if (!champ.picks || champ.picks < 2) return null;

  // Tier de base selon présence
  let base;
  if (champ.presence >= 65)      base = 3; // S
  else if (champ.presence >= 38) base = 2; // A
  else if (champ.presence >= 15) base = 1; // B
  else                            base = 0; // C

  // Confiance WR : pleine confiance à 6+ picks
  const confidence = Math.min(champ.picks, 6) / 6;
  const wrDelta = (champ.win_rate - 50) * confidence;

  // Le WR peut faire monter ou descendre d'1 tier
  if (wrDelta >= 8)       base = Math.min(base + 1, 3);
  else if (wrDelta <= -8) base = Math.max(base - 1, 0);

  return ["C", "B", "A", "S"][base];
};

const TIER_STYLE = {
  S: { bg: "rgba(250,204,21,0.15)",  color: "#facc15", border: "rgba(250,204,21,0.4)" },
  A: { bg: "rgba(34,197,94,0.12)",   color: "#22c55e", border: "rgba(34,197,94,0.35)" },
  B: { bg: "rgba(59,130,246,0.12)",  color: "#60a5fa", border: "rgba(59,130,246,0.35)" },
  C: { bg: "rgba(148,163,184,0.1)",  color: "#94a3b8", border: "rgba(148,163,184,0.3)" },
};

const TierBadge = ({ tier }) => {
  if (!tier) return <span style={{ color: "var(--text-2)", fontSize: 11 }}>—</span>;
  const s = TIER_STYLE[tier];
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      width: 26, height: 26, borderRadius: "var(--radius-xs)",
      background: s.bg, border: `1px solid ${s.border}`,
      color: s.color, fontWeight: 900, fontSize: 13, letterSpacing: 0.5,
    }}>
      {tier}
    </span>
  );
};

// ── Role filter ───────────────────────────────────────────────────────────────
const ROLE_META = {
  ALL:     { label: "Tous",    color: "var(--text-2)" },
  TOP:     { label: "Top",     color: "#f97316" },
  JUNGLE:  { label: "Jungle",  color: "#22c55e" },
  MID:     { label: "Mid",     color: "#a78bfa" },
  ADC:     { label: "ADC",     color: "#60a5fa" },
  SUPPORT: { label: "Support", color: "#f43f5e" },
};

const RoleFilter = ({ role, active, onClick }) => {
  const meta = ROLE_META[role] || { label: role, color: "var(--text-2)" };
  return (
    <button
      onClick={onClick}
      style={{
        display: "flex", alignItems: "center", gap: 6,
        padding: "5px 14px", borderRadius: 6, cursor: "pointer",
        fontSize: 12, fontWeight: 600, transition: "all 0.15s",
        background: active ? meta.color + "22" : "var(--surface-1)",
        border: `1px solid ${active ? meta.color : "var(--border)"}`,
        color: active ? meta.color : "var(--text-2)",
      }}
    >
      {role !== "ALL" && (
        <span style={{ width: 7, height: 7, borderRadius: "50%", background: meta.color, flexShrink: 0 }} />
      )}
      {meta.label}
    </button>
  );
};

// ── DDragon key ───────────────────────────────────────────────────────────────
const toDDKey = (name) => {
  const overrides = {
    "K'Sante": "KSante", "Kai'Sa": "Kaisa", "Wukong": "MonkeyKing",
    "Renata Glasc": "Renata", "Bel'Veth": "Belveth", "Cho'Gath": "Chogath",
    "Dr. Mundo": "DrMundo", "Kog'Maw": "KogMaw", "Kha'Zix": "Khazix",
    "Vel'Koz": "Velkoz", "Nunu & Willump": "Nunu", "Aurelion Sol": "AurelionSol",
    "Jarvan IV": "JarvanIV", "Lee Sin": "LeeSin", "Master Yi": "MasterYi",
    "Miss Fortune": "MissFortune", "Twisted Fate": "TwistedFate",
    "Xin Zhao": "XinZhao", "Tahm Kench": "TahmKench", "LeBlanc": "Leblanc",
    "Rek'Sai": "RekSai",
  };
  return overrides[name] || name.replace(/[^a-zA-Z0-9]/g, "");
};

// ── Delta badge ───────────────────────────────────────────────────────────────
const DeltaBadge = ({ delta }) => {
  if (delta === null || delta === undefined || isNaN(delta)) return null;
  const abs = Math.abs(delta).toFixed(1);
  if (abs === "0.0") return null;
  const positive = delta > 0;
  return (
    <span style={{
      fontSize: 10, fontWeight: 700, marginLeft: 4,
      color: positive ? "var(--success)" : "var(--danger)",
    }}>
      {positive ? "▲" : "▼"}{abs}
    </span>
  );
};

// ── Main component ────────────────────────────────────────────────────────────
const ChampionStats = () => {
  const [selectedChampion, setSelectedChampion] = useState(null);
  const [source, setSource] = useState("save");
  const [data, setData]               = useState(null);
  const [prevData, setPrevData]       = useState(null);
  const [splits, setSplits]           = useState([]);
  const [selectedSplit, setSelectedSplit] = useState("current");
  const [loading, setLoading]         = useState(true);
  const [sortBy, setSortBy]           = useState("presence");
  const [sortDir, setSortDir]         = useState("desc");
  const [roleFilter, setRoleFilter]   = useState("ALL");
  const [ddVersion, setDdVersion]     = useState("14.24.1");

  useEffect(() => {
    fetch("https://ddragon.leagueoflegends.com/api/versions.json")
      .then(r => r.json()).then(v => { if (v[0]) setDdVersion(v[0]); }).catch(() => {});
    API_CLIENT.get("/stats/splits").then(r => setSplits(r.data)).catch(() => {});
  }, []);

  // Fetch current split
  useEffect(() => {
    setLoading(true);
    let active = true;
    API_CLIENT.get("/stats/champions", { params: { split: selectedSplit, source } })
      .then(r => { if (active) setData(r.data); })
      .catch(() => { if (active) setData(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [selectedSplit, source]);

  // Fetch previous split for delta computation (only on "current")
  useEffect(() => {
    if (source !== "save" || selectedSplit !== "current" || splits.length < 2) { setPrevData(null); return; }
    const prevKey = splits[1]?.key;
    if (!prevKey || prevKey === "current") { setPrevData(null); return; }
    API_CLIENT.get("/stats/champions", { params: { split: prevKey } })
      .then(r => setPrevData(r.data))
      .catch(() => setPrevData(null));
  }, [selectedSplit, splits, source]);

  // Build delta map: champName → delta WR
  const deltaMap = useMemo(() => {
    if (!prevData?.champions || !data?.champions) return {};
    const prev = {};
    prevData.champions.forEach(c => { prev[c.name] = c.win_rate; });
    const map = {};
    data.champions.forEach(c => {
      if (prev[c.name] !== undefined && c.picks >= 2) {
        map[c.name] = c.win_rate - prev[c.name];
      }
    });
    return map;
  }, [data, prevData]);

  const sorted = useMemo(() => {
    if (!data?.champions) return [];
    const filtered = roleFilter === "ALL"
      ? data.champions
      : data.champions.filter(c => c.main_role === roleFilter);
    return [...filtered].sort((a, b) =>
      sortDir === "desc" ? b[sortBy] - a[sortBy] : a[sortBy] - b[sortBy]
    );
  }, [data, sortBy, sortDir, roleFilter]);

  const toggleSort = (col) => {
    if (sortBy === col) setSortDir(d => d === "desc" ? "asc" : "desc");
    else { setSortBy(col); setSortDir("desc"); }
  };

  const SortHeader = ({ col, label, align = "center" }) => (
    <th onClick={() => toggleSort(col)} style={{
      padding: "10px 12px", textAlign: align,
      cursor: "pointer", userSelect: "none", fontSize: 11, fontWeight: 700,
      textTransform: "uppercase", letterSpacing: 1,
      color: sortBy === col ? "var(--accent)" : "var(--text-2)",
      whiteSpace: "nowrap",
    }}>
      {label} {sortBy === col ? (sortDir === "desc" ? "↓" : "↑") : ""}
    </th>
  );

  const wrColor = (wr) => wr >= 55 ? "var(--success)" : wr <= 45 ? "var(--danger)" : "var(--text-1)";

  // Tier counts for legend
  const tierCounts = useMemo(() => {
    const counts = { S: 0, A: 0, B: 0, C: 0 };
    sorted.forEach(c => { const t = getTier(c); if (t) counts[t]++; });
    return counts;
  }, [sorted]);

  const hasDelta = Object.keys(deltaMap).length > 0;

  return (
    <div className="animate-slide-up">
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
        <h2 className="font-heading" style={{ fontSize: 32 }}>
          <ChartLine size={28} style={{ marginRight: 10, color: "var(--accent)" }} />
          Stats Champions
        </h2>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {source === "save" && splits.map(s => (
            <button
              key={s.key}
              onClick={() => setSelectedSplit(s.key)}
              className={selectedSplit === s.key ? "btn-primary" : "btn-secondary"}
              style={{ fontSize: 12, padding: "6px 14px" }}
            >
              {s.label}
              {s.total_games > 0 && <span style={{ marginLeft: 6, opacity: 0.7 }}>({s.total_games}G)</span>}
            </button>
          ))}
        </div>
      </div>

      {/* Subtitle + tier legend */}
      {data && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
          <div style={{ fontSize: 13, color: "var(--text-2)" }}>
            {data.split_label} — {data.total_games} game{data.total_games !== 1 ? "s" : ""} jouée{data.total_games !== 1 ? "s" : ""}
            {hasDelta && <span style={{ marginLeft: 8, color: "var(--text-2)", fontSize: 11 }}>· delta vs split précédent</span>}
          </div>
          {data.total_games > 0 && (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {["S", "A", "B", "C"].map(t => (
                <div key={t} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <TierBadge tier={t} />
                  <span style={{ fontSize: 11, color: "var(--text-2)" }}>{tierCounts[t]}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <label style={{ display: "block", marginBottom: 12 }}>Source des statistiques {" "}
        <select value={source} onChange={event => { setSource(event.target.value); setSelectedChampion(null); }}>
          <option value="save">Sauvegarde</option><option value="pro">Matchs pros 2026</option>
        </select>
      </label>
      {loading && <div style={{ textAlign: "center", padding: 60, color: "var(--text-2)" }}>Chargement...</div>}

      {!loading && data?.total_games === 0 && (
        <div className="card" style={{ textAlign: "center", padding: 60 }}>
          <ChartLine size={64} style={{ color: "var(--text-2)", marginBottom: 16 }} />
          <h3 className="font-heading" style={{ marginBottom: 8 }}>Aucun match joué</h3>
          <p style={{ color: "var(--text-2)" }}>Les stats apparaîtront au fur et à mesure des matchs.</p>
        </div>
      )}

      {/* Role filters */}
      {!loading && data?.total_games > 0 && (
        <div style={{ display: "flex", gap: 6, marginBottom: 16, flexWrap: "wrap" }}>
          {Object.keys(ROLE_META).map(role => (
            <RoleFilter
              key={role}
              role={role}
              active={roleFilter === role}
              onClick={() => setRoleFilter(role)}
            />
          ))}
        </div>
      )}

      {/* Table */}
      {!loading && sorted.length > 0 && (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr style={{ borderBottom: "2px solid var(--border)", background: "var(--surface-1)" }}>
                <th style={{ padding: "10px 12px", textAlign: "center", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, color: "var(--text-2)", width: 52 }}>Tier</th>
                <SortHeader col="name" label="Champion" align="left" />
                <SortHeader col="picks" label="Picks" />
                <SortHeader col="pick_rate" label="Pick %" />
                <SortHeader col="bans" label="Bans" />
                <SortHeader col="ban_rate" label="Ban %" />
                <SortHeader col="presence" label="Présence %" />
                <SortHeader col="win_rate" label="Win Rate" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((champ, i) => {
                const tier = getTier(champ);
                const delta = deltaMap[champ.name];
                const roleColor = ROLE_META[champ.main_role]?.color || "var(--text-2)";
                return (
                  <tr key={champ.name} style={{
                    borderBottom: "1px solid var(--border)",
                    background: i % 2 === 0 ? "transparent" : "var(--surface-1)",
                  }}>
                    {/* Tier */}
                    <td style={{ padding: "8px 12px", textAlign: "center" }}>
                      <TierBadge tier={tier} />
                    </td>

                    {/* Champion + role dot */}
                    <td style={{ padding: "8px 12px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <img
                          src={`https://ddragon.leagueoflegends.com/cdn/${ddVersion}/img/champion/${toDDKey(champ.name)}.png`}
                          alt={champ.name}
                          style={{ width: 32, height: 32, borderRadius: "var(--radius-xs)", border: "1px solid var(--border)" }}
                          onError={e => { e.currentTarget.style.opacity = "0"; }}
                        />
                        <div>
                          <button type="button" className="btn-secondary" onClick={() => setSelectedChampion(champ)}>{champ.name}</button>
                          {champ.main_role && (
                            <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 2 }}>
                              <span style={{ width: 6, height: 6, borderRadius: "50%", background: roleColor }} />
                              <span style={{ fontSize: 10, color: roleColor, fontWeight: 600 }}>{champ.main_role}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Picks */}
                    <td style={{ textAlign: "center", padding: "8px 12px" }}>
                      <span className="font-stats" style={{ fontWeight: 700 }}>{champ.picks}</span>
                    </td>

                    {/* Pick % */}
                    <td style={{ textAlign: "center", padding: "8px 12px" }}>
                      <span className="font-stats" style={{ color: "var(--accent)" }}>{champ.pick_rate}%</span>
                    </td>

                    {/* Bans */}
                    <td style={{ textAlign: "center", padding: "8px 12px" }}>
                      <span className="font-stats" style={{ fontWeight: 700 }}>{champ.bans}</span>
                    </td>

                    {/* Ban % */}
                    <td style={{ textAlign: "center", padding: "8px 12px" }}>
                      <span className="font-stats" style={{ color: "var(--danger)" }}>{champ.ban_rate}%</span>
                    </td>

                    {/* Présence bar */}
                    <td style={{ textAlign: "center", padding: "8px 12px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
                        <div style={{ width: 60, height: 6, background: "var(--border)", borderRadius: 3, overflow: "hidden" }}>
                          <div style={{ width: `${Math.min(100, champ.presence)}%`, height: "100%", background: "var(--amber)", borderRadius: 3 }} />
                        </div>
                        <span className="font-stats" style={{ color: "var(--amber)", fontSize: 12 }}>{champ.presence}%</span>
                      </div>
                    </td>

                    {/* Win Rate + delta */}
                    <td style={{ textAlign: "center", padding: "8px 12px" }}>
                      {champ.picks > 0 ? (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                          <span className="font-stats" style={{ fontWeight: 700, color: wrColor(champ.win_rate) }}>
                            {champ.win_rate}%
                          </span>
                          <DeltaBadge delta={delta} />
                        </div>
                      ) : (
                        <span style={{ color: "var(--text-2)", fontSize: 12 }}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {selectedChampion && <ChampionProfile champion={selectedChampion} split={selectedSplit} label={data?.split_label} initialSource={source}
        role={roleFilter === "ALL" ? undefined : roleFilter} onClose={() => setSelectedChampion(null)} />}
    </div>
  );
};

function Compare({standings, userTeam}) {
  const [club, setClub] = useState(standings.find(t => t.id!==userTeam.id)?.id || userTeam.id);
  const [role, setRole] = useState("TOP");
  const [other, setOther] = useState(null);
  const [error,setError] = useState(false);
  useEffect(() => {
    let live = true;
    setError(false);
    setOther(null);
    API_CLIENT.get("/teams/"+club).then(({data}) => {
      if (live) setOther(data);
    }).catch(() => { if (live) setError(true); });
    return () => { live=false; };
  },[club]);
  const starter = userTeam.players.find(p => p.position===role && p.is_starter);
  const player = other?.players?.find(p => p.position===role && p.is_starter && p.id!==starter?.id)
    || other?.players?.find(p => p.position===role && p.id!==starter?.id);
  return <section className="v-panel">
    <div className="v-head"><h3>Comparer avec mon titulaire</h3>
      <select aria-label="Poste" value={role} onChange={e => setRole(e.target.value)}>
        {["TOP","JUNGLE","MID","ADC","SUPPORT"].map(r => <option key={r}>{r}</option>)}
      </select>
      <select aria-label="Club à comparer" value={club} onChange={e => setClub(e.target.value)}>
        {standings.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    </div>
    {player && starter ? <div className="v-columns" style={{padding:18}}>
      <div className="v-scroll"><table className="v-table">
        <thead><tr><th>Attribut</th><th>{starter.name}</th><th>{player.name}</th></tr></thead>
        <tbody>{Object.entries(ATTRIBUTE_LABELS).map(([key,label]) =>
          <tr key={key}><td>{label}</td>{[starter,player].map(p => <td key={p.id}>{p.attribute_profile?.attributes?.[key]?.value ?? "—"}</td>)}</tr>)}
          <tr><th>Note globale</th><td>{starter.rating}</td><td>{player.rating}</td></tr></tbody>
      </table></div>
      <AttributeComparison player={player} starter={starter}/>
    </div> : <p className="v-row">{error ? "Club indisponible" : !other ? "Chargement…" : "Pas de duel disponible à ce poste. Choisis un autre club ou poste."}</p>}
  </section>;
}

export default function StatsPage({standings=[], userTeam, schedule=[]}) {
  const [view,setView] = useState("champions");
  return <div className="v-stack">
    <div className="v-head"><h1 className="v-title">Statistiques</h1>
      <nav className="v-tabs" aria-label="Vues statistiques">
        {Object.entries({champions:"Champions",matchups:"Matchups",clubs:"Équipes",compare:"Joueurs"}).map(([key,label]) =>
          <button key={key} aria-pressed={view===key} onClick={() => setView(key)}>{label}</button>)}
      </nav>
    </div>
    {view==="champions" && <ChampionStats/>}
    {view==="matchups" && <MatchupStats/>}
    {view==="compare" && userTeam && <Compare standings={standings} userTeam={userTeam}/>}
    {view==="clubs" && <section className="v-panel">
      <div className="v-head"><h3>Saison régulière</h3><span className="v-sub">Sauvegarde · séries terminées</span></div>
      <div className="v-scroll"><table className="v-table"><thead><tr>
        <th>Club</th><th>Séries</th><th>Victoires</th><th>Manches gagnées</th><th>Manches perdues</th><th>Diff.</th>
      </tr></thead><tbody>{standings.map(t => {
        const games = schedule.filter(m => m.played && [m.team1,m.team2].includes(t.id));
        const score = own => games.reduce((sum,m) => sum+Number((m.team1===t.id)===own ? m.score1 : m.score2),0);
        const known = games.length && games.every(m => m.score1!=null && m.score2!=null);
        return <tr key={t.id}><td>{t.name}</td><td>{games.length}</td><td>{games.filter(m => m.winner===t.id).length}</td>
          <td>{known ? score(true) : "—"}</td><td>{known ? score(false) : "—"}</td><td>{known ? score(true)-score(false) : "—"}</td></tr>;
      })}</tbody></table></div>
    </section>}
  </div>;
}
