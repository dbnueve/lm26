import React, { useEffect, useMemo, useRef, useState } from "react";
import { _ddVersion, toDDragonKey } from "./ddHelpers";
import { parseSec, KILL_TYPES } from "./timelineHelpers";
import mapBg from "./lol_map.jpg";
import { activeDeathAt, movementPosition, simulateMapMovement } from "./mapMovement";

/*
   POSITIONS CLÉS — calibrées sur la carte fournie
   Origine : haut-gauche (0,0) → bas-droit (100,100)

   Repères visuels identifiés sur l'image :
   - Spawn Blue  : bas-gauche, zone grise ~(8, 87)
   - Spawn Red   : haut-droit, zone grise ~(92, 9)
   - Baron Pit   : haut-gauche rivière ~(24, 32)
   - Drake Pit   : bas-droite rivière  ~(74, 68)
   - Top lane    : longe le bord gauche/haut
   - Bot lane    : longe le bord droit/bas
   - Mid lane    : diagonale centre
═══════════════════════════════════════════════════════════════ */
const POS = {
  // ── Spawns ──
  spawn_blue: { x: 8,  y: 87 },
  spawn_red:  { x: 92, y: 10 },
  blue_nexus: { x: 14, y: 86 },
  red_nexus:  { x: 86, y: 14 },

  // ── Objectifs majeurs ──
  baron:      { x: 34, y: 30 },  // fosse Baron (haut-gauche rivière)
  herald:     { x: 34, y: 30 },  // même fosse avant 20min
  drake:      { x: 67, y: 70 },  // fosse Drake (bas-droite rivière)
  elder:      { x: 67, y: 70 },

  // ── Scuttles (rivière) ──
  scuttle_top: { x: 30, y: 35 }, // crabe rivière top-mid
  scuttle_bot: { x: 71, y: 65 }, // crabe rivière bot-mid

  // ── Top lane — jalons progressifs bord gauche→haut ──
  // La top lane descend en diagonale douce du bas-gauche au haut-droit côté bord
  blue_top_base:   { x: 11, y: 78 }, // sortie de base vers top
  blue_top_t2:     { x: 12, y: 62 }, // zone T2
  blue_top_t1:     { x: 13, y: 48 }, // tour T1 blue top
  blue_top_mid:    { x: 15, y: 35 }, // milieu top lane
  blue_top_push:   { x: 19, y: 22 }, // pression côté rouge top

  red_top_base:    { x: 89, y: 22 }, // sortie base rouge
  red_top_t2:      { x: 62, y: 11 }, // zone T2 rouge
  red_top_t1:      { x: 46, y: 11 }, // tour T1 rouge top
  red_top_mid:     { x: 33, y: 12 }, // milieu top rouge
  red_top_push:    { x: 21, y: 14 }, // pression sous T1 blue top

  // ── Mid lane — diagonale centre ──
  blue_mid_base:   { x: 18, y: 82 }, // sortie base bleue vers mid
  blue_mid_t1:     { x: 36, y: 64 }, // tour mid T1 blue
  blue_mid_center: { x: 50, y: 50 }, // centre mid
  blue_mid_push:   { x: 62, y: 38 }, // sous tour mid rouge

  red_mid_base:    { x: 82, y: 18 },
  red_mid_t1:      { x: 64, y: 36 },
  red_mid_center:  { x: 50, y: 50 },
  red_mid_push:    { x: 38, y: 62 },

  // ── Bot lane — jalons bord bas→droit ──
  blue_bot_base:   { x: 20, y: 90 }, // sortie base bleue vers bot
  blue_bot_t2:     { x: 48, y: 90 }, // zone T2 bot blue
  blue_bot_t1:     { x: 62, y: 88 }, // tour bot T1 blue
  blue_bot_mid:    { x: 74, y: 84 }, // milieu bot lane
  blue_bot_push:   { x: 83, y: 77 }, // pression côté rouge bot

  red_bot_base:    { x: 80, y: 10 }, // sortie base rouge
  red_bot_t2:      { x: 87, y: 52 }, // zone T2 rouge bot
  red_bot_t1:      { x: 87, y: 62 }, // tour T1 rouge bot
  red_bot_mid:     { x: 86, y: 72 }, // milieu bot rouge
  red_bot_push:    { x: 77, y: 82 }, // pression sous T1 blue bot

  // ── Jungle Blue (quadrant bas-gauche) ──
  // Ordonnés dans l'ordre de clear standard : Gromp→Blue→Wolves→Raptors→Red→Krugs
  blue_gromp:    { x: 15, y: 42 },
  blue_bluebuff: { x: 24, y: 50 },
  blue_wolves:   { x: 27, y: 58 },
  blue_raptors:  { x: 44, y: 68 },
  blue_redbuff:  { x: 54, y: 74 },
  blue_krugs:    { x: 60, y: 83 },

  // ── Jungle Red (quadrant haut-droit, symétrique point (50,50)) ──
  red_gromp:    { x: 85, y: 58 },
  red_bluebuff: { x: 76, y: 50 },
  red_wolves:   { x: 73, y: 42 },
  red_raptors:  { x: 56, y: 32 },
  red_redbuff:  { x: 46, y: 26 },
  red_krugs:    { x: 40, y: 17 },

  // ── Zones de regroupement ──
  mid_river_blue: { x: 44, y: 56 }, // rivière côté blue mid
  mid_river_red:  { x: 56, y: 44 }, // rivière côté red mid
};
export { POS as MAP_POINTS };

// Tours de lane dans leur ordre de destruction.
// Coordonnées calibrées sur la map LoL (blue = bas-gauche, red = haut-droit).
const TOWERS = {
  blue: {
    top: [
      { x: 13, y: 30 },  // outer
      { x: 11, y: 55 },  // inner
      { x: 8, y: 71 },  // inhib
    ],
    mid: [
      { x: 40, y: 57 },  // outer
      { x: 34, y: 68 },  // inner
      { x: 25, y: 75 },  // inhib
    ],
    bot: [
      { x: 71, y: 93 },  // outer
      { x: 47, y: 90 },  // inner
      { x: 29, y: 92 },  // inhib
    ],
  },
  red: {
    top: [
      { x: 29, y: 7 },  // outer
      { x: 54, y: 10 },  // inner
      { x: 71, y: 9 },  // inhib
    ],
    mid: [
      { x: 61, y: 43 },  // outer
      { x: 66, y: 32 },  // inner
      { x: 75, y: 25 },  // inhib
    ],
    bot: [
      { x: 93, y: 69 },  // outer
      { x: 89, y: 45 },  // inner
      { x: 92, y: 29 },  // inhib
    ],
  },
};
const TOWER_EVENTS = new Set(["tower", "first_tower"]);
const TOWER_LANES = ["mid", "bot", "top"];
const TOWER_MARKERS = Object.entries(TOWERS).flatMap(([side, lanes]) => TOWER_LANES.flatMap(lane =>
  lanes[lane].map((point, index) => ({ ...point, side, lane, index, kind: "tower", key: `${side}-${lane}-${index}` }))));

/* ═══════════════════════════════════════════════════════════════
   COORDONNÉES DES ÉVÉNEMENTS sur la carte
═══════════════════════════════════════════════════════════════ */
const EVENT_COORDS = {
  drake:    POS.drake,
  elder:    POS.elder,
  baron:    POS.baron,
  herald:   POS.herald,
  mid_lane: POS.blue_mid_center,

  blue_tower_top_t1: POS.blue_top_t1,
  blue_tower_top_t2: POS.blue_top_t2,
  blue_tower_mid_t1: POS.blue_mid_t1,
  blue_tower_bot_t1: POS.blue_bot_t1,
  blue_inhib_top:   { x: 9, y: 76 },
  blue_inhib_mid:    { x: 22, y: 78 },
  blue_inhib_bot:    { x: 24, y: 91 },

  red_tower_top_t1:  POS.red_top_t1,
  red_tower_top_t2:  POS.red_top_t2,
  red_tower_mid_t1:  POS.red_mid_t1,
  red_tower_bot_t1:  POS.red_bot_t1,
  red_inhib_top:    { x: 76, y: 9 },
  red_inhib_mid:     { x: 78, y: 22 },
  red_inhib_bot:     { x: 91, y: 25 },

  spawn_blue: POS.spawn_blue,
  spawn_red:  POS.spawn_red,
};

const BASE_STRUCTURES = {
  blue: { nexus: POS.blue_nexus, towers: [{ x: 13, y: 81 }, { x: 19, y: 86 }] },
  red: { nexus: POS.red_nexus, towers: [{ x: 87, y: 19 }, { x: 81, y: 14 }] },
};
const STRUCTURE_MARKERS = [...TOWER_MARKERS, ...Object.entries(BASE_STRUCTURES).flatMap(([side, base]) => [
  ...TOWER_LANES.map(lane => ({
    ...EVENT_COORDS[`${side}_inhib_${lane}`], side, lane, kind: "inhibitor", key: `${side}-${lane}-inhibitor`,
  })),
  ...base.towers.map((point, index) => ({
    ...point, side, kind: "nexus_tower", key: `${side}-nexus-tower-${index + 1}`,
  })),
  { ...base.nexus, side, kind: "nexus", key: `${side}-nexus` },
])];
const STRUCTURE_BY_ID = new Map(STRUCTURE_MARKERS.map(marker => [marker.key, marker]));
const TOWER_DESTRUCTION_EVENTS = new Set([...TOWER_EVENTS, "nexus_tower"]);

const EVENT_ICONS = {
  kill:        "⚔️",
  first_blood: "🩸",
  drake:       "🐉",
  elder:       "🟣",
  baron:       "👑",
  herald:      "🔮",
  tower:       "🏯",
  first_tower: "🏯",
  inhibitor:   "💠",
  game_end:    "🏆",
};

// Community Dragon : icônes minimap LoL officielles
const CDRAGON_ICONS_BASE = "https://raw.communitydragon.org/latest/game/assets/ux/minimap/icons";
export const CDRAGON_URLS = {
  baron:        `${CDRAGON_ICONS_BASE}/baron.png`,
  herald:       `${CDRAGON_ICONS_BASE}/riftherald.png`,
  tower:        `${CDRAGON_ICONS_BASE}/tower.png`,
  inhibitor:    `${CDRAGON_ICONS_BASE}/inhibitor.png`,
  nexus:        `${CDRAGON_ICONS_BASE}/icon_ui_nexus_minimap_v2.png`,
  drake:        `${CDRAGON_ICONS_BASE}/dragon.png`,
  drake_elder:  `${CDRAGON_ICONS_BASE}/dragon_elder.png`,
  drake_infernal: `${CDRAGON_ICONS_BASE}/dragon_infernal.png`,
  drake_mountain: `${CDRAGON_ICONS_BASE}/dragon_mountain.png`,
  drake_ocean:    `${CDRAGON_ICONS_BASE}/dragon_ocean.png`,
  drake_cloud:    `${CDRAGON_ICONS_BASE}/dragon_cloud.png`,
  drake_hextech:  `${CDRAGON_ICONS_BASE}/dragon_hextech.png`,
  drake_chemtech: `${CDRAGON_ICONS_BASE}/dragon_chemtech.png`,
};

const CDRAGON_PINGS_BASE = "https://raw.communitydragon.org/latest/game/assets/ux/minimap/pings";

// Mapping event → URL CommunityDragon (priorité avant fallback emoji)
export const EVENT_ICON_URLS = {
  baron:       CDRAGON_URLS.baron,
  herald:      CDRAGON_URLS.herald,
  tower:       CDRAGON_URLS.tower,
  first_tower: CDRAGON_URLS.tower,
  nexus_tower: CDRAGON_URLS.tower,
  inhibitor:   CDRAGON_URLS.inhibitor,
  drake:       CDRAGON_URLS.drake,
  elder:       CDRAGON_URLS.drake_elder,
  kill:        `${CDRAGON_PINGS_BASE}/all_in.png`,
  first_blood: `${CDRAGON_PINGS_BASE}/all_in.png`,
};

const DRAKE_KINDS = ["infernal", "mountain", "ocean", "cloud", "hextech", "chemtech"];

/**
 * Détermine le type d'un drake selon son index dans la timeline.
 * - Drakes #0, #1, #2 : 3 types DIFFÉRENTS tirés sans remise parmi les 6 éléments.
 * - Drake #2 fixe le "soul type".
 * - Drakes #3+ jusqu'à Elder : tous du type du #2 (soul drake).
 * Déterministe via PRNG seedé sur seedKey → stable au scrubbing.
 */
export function getDrakeKind(drakeIndex, seedKey = "match") {
  const seed = (typeof seedKey === "string"
    ? seedKey.split("").reduce((s, c) => ((s * 31) | 0) + c.charCodeAt(0), 0)
    : seedKey | 0);
  // Tirage sans remise parmi DRAKE_KINDS, ordre déterministe par seed
  let s = seed | 0;
  const rng = () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Fisher-Yates shuffle déterministe
  const shuffled = [...DRAKE_KINDS];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  if (drakeIndex < 3) return shuffled[drakeIndex];
  // Le 3e drake (index 2) fixe le soul, tous les suivants reprennent ce type
  return shuffled[2];
}

/**
 * Composant utilitaire : icône d'événement (image CommunityDragon
 * avec fallback emoji si l'asset 404). Sortie en bloc <span> inline.
 */
export function EventIcon({ type, size = 14, drakeIndex = null, seedKey = "match", style = {} }) {
  const isDrake = type === "drake" && drakeIndex != null;
  const url = isDrake
    ? CDRAGON_URLS[`drake_${getDrakeKind(drakeIndex, seedKey)}`]
    : EVENT_ICON_URLS[type];
  const fallback = EVENT_ICONS[type] || "•";

  if (!url) {
    return <span style={{ fontSize: size, ...style }}>{fallback}</span>;
  }
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      width: size, height: size, ...style,
    }}>
      <img
        src={url}
        alt={type}
        style={{ width: "100%", height: "100%", objectFit: "contain" }}
        onError={(e) => {
          const span = document.createElement("span");
          span.textContent = fallback;
          span.style.fontSize = `${size}px`;
          e.currentTarget.replaceWith(span);
        }}
      />
    </span>
  );
}

const EVENT_PING_COLOR = {
  kill:        "#ef4444",
  first_blood: "#dc2626",
  drake:       "#f97316",
  elder:       "#a855f7",
  baron:       "#eab308",
  herald:      "#6366f1",
  tower:       "#94a3b8",
  first_tower: "#64748b",
  inhibitor:   "#22d3ee",
  game_end:    "#facc15",
};

const ROLE_LABELS = ["TOP", "JGL", "MID", "BOT", "SUP"];
const MAJOR_OBJECTIVES = new Set(["drake", "baron", "elder", "herald"]);

function getEventCoords(item) {
  if (item.x != null && item.y != null) return { x: item.x, y: item.y };
  if (EVENT_COORDS[item.type]) return EVENT_COORDS[item.type];

  const desc   = (item.description || "").toLowerCase();
  const isBlue = item.team === 1 || item.team === 100;
  const side   = isBlue ? "red" : "blue";

  if (item.type === "tower" || item.type === "first_tower") {
    if (desc.includes("top") || desc.includes("haut")) return EVENT_COORDS[`${side}_tower_top_t1`] ?? POS.blue_mid_center;
    if (desc.includes("bot") || desc.includes("bas"))  return EVENT_COORDS[`${side}_tower_bot_t1`] ?? POS.blue_mid_center;
    return EVENT_COORDS[`${side}_tower_mid_t1`] ?? POS.blue_mid_center;
  }
  if (item.type === "inhibitor") {
    if (desc.includes("top") || desc.includes("haut")) return EVENT_COORDS[`${side}_inhib_top`];
    if (desc.includes("bot") || desc.includes("bas"))  return EVENT_COORDS[`${side}_inhib_bot`];
    return EVENT_COORDS[`${side}_inhib_mid`];
  }
  if (item.type === "game_end") return isBlue ? EVENT_COORDS.spawn_red : EVENT_COORDS.spawn_blue;

  // ── Kill / first_blood : estimer la position depuis le rôle de la victime ──
  // Les kills en lane ont tendance à se passer autour du milieu de lane de la victime.
  if (KILL_TYPES.has(item.type)) {
    const victimPos = item.victim_position ?? item.victim_role ?? "";
    const vp = victimPos.toUpperCase();
    // Côté de la victime (équipe qui meurt = adverse du tueur)
    const victimIsBlue = !isBlue; // item.team = équipe du killer
    const vs = victimIsBlue ? "blue" : "red";

    if (vp.includes("TOP"))     return victimIsBlue ? POS.blue_top_mid  : POS.red_top_mid;
    if (vp.includes("MID"))     return POS.blue_mid_center;
    if (vp.includes("BOT") || vp.includes("ADC") || vp.includes("SUPPORT"))
      return victimIsBlue ? POS.blue_bot_mid  : POS.red_bot_mid;
    if (vp.includes("JUNGLE") || vp.includes("JGL"))
      return victimIsBlue ? POS.blue_redbuff : POS.red_redbuff;

    // Description textuelle de l'événement
    if (desc.includes("top"))    return victimIsBlue ? POS.blue_top_mid  : POS.red_top_mid;
    if (desc.includes("bot"))    return victimIsBlue ? POS.blue_bot_mid  : POS.red_bot_mid;
    if (desc.includes("mid"))    return POS.blue_mid_center;
    if (desc.includes("river") || desc.includes("rivière"))
      return victimIsBlue ? POS.mid_river_blue : POS.mid_river_red;
    if (desc.includes("baron") || desc.includes("herald")) return POS.baron;
    if (desc.includes("drake") || desc.includes("dragon")) return POS.drake;
  }

  return POS.blue_mid_center;
}

function enrichMapEvents(events) {
  const timed = events.map(event => ({ ...event, second: parseSec(event.time) })).sort((a, b) => a.second - b.second);
  const objectives = timed.filter(event => MAJOR_OBJECTIVES.has(event.type));
  const destroyed = new Set();
  return timed.map(event => {
    const side = event.team === 1 || event.team === 100 ? "red" : "blue";
    let structure = STRUCTURE_BY_ID.get(event.structure_id);
    if (!structure && TOWER_EVENTS.has(event.type) && [1, 2, 100, 200].includes(event.team)) {
      const description = (event.description || "").toLowerCase();
      const lane = event.lane || (/\b(top|haut)\b/.test(description) ? "top"
        : /\b(bot|bas)\b/.test(description) ? "bot" : /\b(mid|milieu)\b/.test(description) ? "mid" : null);
      const candidates = TOWER_MARKERS.filter(tower => tower.side === side && (!lane || tower.lane === lane) && !destroyed.has(tower.key));
      structure = event.x != null && event.y != null
        ? candidates.sort((a, b) => Math.hypot(a.x - event.x, a.y - event.y) - Math.hypot(b.x - event.x, b.y - event.y))[0]
        : candidates.sort((a, b) => a.index - b.index)[0];
    } else if (!structure && event.type === "inhibitor") {
      const description = (event.description || "").toLowerCase();
      const lane = event.lane || (/\b(top|haut)\b/.test(description) ? "top"
        : /\b(bot|bas)\b/.test(description) ? "bot" : "mid");
      structure = STRUCTURE_BY_ID.get(`${side}-${lane}-inhibitor`);
    } else if (!structure && event.type === "game_end") {
      structure = STRUCTURE_BY_ID.get(`${side}-nexus`);
    }
    if (structure) {
      destroyed.add(structure.key);
      return { ...event, lane: event.lane ?? structure.lane,
        mapX: structure.x, mapY: structure.y, destroyedStructure: structure.key };
    }
    const fightLocation = STRUCTURE_BY_ID.get(event.location_structure_id);
    if (fightLocation) return { ...event, mapX: fightLocation.x, mapY: fightLocation.y };
    let coords = getEventCoords(event);
    if (KILL_TYPES.has(event.type) && event.x == null && event.y == null && event.second >= 840
        && timed.some(other => other !== event && KILL_TYPES.has(other.type) && Math.abs(other.second - event.second) <= 16)) {
      const nearby = objectives.filter(objective => Math.abs(objective.second - event.second) <= 28)
        .sort((a, b) => Math.abs(a.second - event.second) - Math.abs(b.second - event.second))[0];
      if (nearby) coords = getEventCoords(nearby);
    }
    return { ...event, mapX: coords.x, mapY: coords.y };
  });
}

function PingEffect({ x, y, size, color, id }) {
  return (
    <>
      <div style={{
        position: "absolute",
        left: `${x}%`, top: `${y}%`,
        transform: "translate(-50%, -50%)",
        width: size * 0.38, height: size * 0.38,
        borderRadius: "50%",
        border: `2px solid ${color}`,
        animation: "pingExpand 1.6s ease-out forwards",
        pointerEvents: "none", zIndex: 20,
      }} />
      <div style={{
        position: "absolute",
        left: `${x}%`, top: `${y}%`,
        transform: "translate(-50%, -50%)",
        width: size * 0.18, height: size * 0.18,
        borderRadius: "50%",
        border: `1.5px solid ${color}`,
        animation: "pingExpand 1.6s ease-out 0.25s forwards",
        pointerEvents: "none", zIndex: 20,
      }} />
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════
   COMPOSANT CHAMPION AVATAR
═══════════════════════════════════════════════════════════════ */
function ChampionAvatar({ player, roleIndex, isBlue, matchSec, trajectory, size, iconSize }) {
  const [hovered, setHovered] = useState(false);
  const previousSec = useRef(matchSec);
  const jumped = trajectory.teleports.some(second => second > previousSec.current && second <= matchSec);
  useEffect(() => { previousSec.current = matchSec; }, [matchSec]);
  const pos = movementPosition(trajectory, matchSec);
  const deathData = activeDeathAt(trajectory.deaths, matchSec);

  const ddKey     = toDDragonKey(player.champion || "");
  const isDead    = deathData && matchSec >= deathData.deathSec && matchSec < deathData.respawnSec;
  const remainSec = isDead ? Math.ceil(deathData.respawnSec - matchSec) : 0;
  const totalTimer = isDead ? Math.max(1, deathData.respawnSec - deathData.deathSec) : 1;
  const timerPct  = isDead ? remainSec / totalTimer : 0;

  const offset = (roleIndex - 2) * 0.9;
  const px = ((pos.x + offset) / 100) * size - iconSize / 2;
  const py = ((pos.y + (isBlue ? offset : -offset)) / 100) * size - iconSize / 2;

  const ring    = isBlue ? "#3b82f6" : "#ef4444";
  const arcR    = iconSize / 2 + 3;
  const arcC    = 2 * Math.PI * arcR;
  const arcDash = arcC * timerPct;

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        position: "absolute",
        top: 0, left: 0,
        transform: `translate(${px}px, ${py}px)`,
        width: iconSize, height: iconSize,
        transition: jumped || isDead ? "none" : "transform 0.16s linear, opacity 0.3s",
        zIndex: hovered ? 50 : 10,
        cursor: "pointer",
        pointerEvents: "auto",
      }}
    >
      {/* Arc timer mort */}
      {isDead && (
        <svg style={{
          position: "absolute",
          top: -(arcR - iconSize / 2) - 1,
          left: -(arcR - iconSize / 2) - 1,
          width: arcR * 2 + 2, height: arcR * 2 + 2,
          pointerEvents: "none", zIndex: 12,
        }}
          viewBox={`0 0 ${arcR * 2 + 2} ${arcR * 2 + 2}`}
        >
          <circle cx={arcR + 1} cy={arcR + 1} r={arcR}
            fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="2" />
          <circle cx={arcR + 1} cy={arcR + 1} r={arcR}
            fill="none"
            stroke={remainSec <= 5 ? "#fbbf24" : "#ef4444"}
            strokeWidth="2"
            strokeDasharray={`${arcDash} ${arcC}`}
            strokeLinecap="round"
            transform={`rotate(-90 ${arcR + 1} ${arcR + 1})`}
          />
        </svg>
      )}

      {/* Anneau équipe */}
      <div style={{
        position: "absolute", inset: -2,
        borderRadius: "50%",
        border: `2px solid ${isDead ? "rgba(255,255,255,0.07)" : ring}`,
        boxShadow: isDead ? "none"
          : hovered ? `0 0 10px ${ring}, 0 0 18px ${ring}44`
          : `0 0 5px ${ring}88`,
        pointerEvents: "none",
        transition: "box-shadow 0.3s",
      }} />

      {/* Avatar champion */}
      <img
        src={`https://ddragon.leagueoflegends.com/cdn/${_ddVersion}/img/champion/${ddKey}.png`}
        alt={player.champion}
        style={{
          width: "100%", height: "100%",
          borderRadius: "50%",
          objectFit: "cover",
          display: "block",
          filter: isDead ? "grayscale(1) brightness(0.18)" : "none",
          transition: "filter 0.4s",
        }}
        onError={e => { e.currentTarget.style.display = "none"; }}
      />

      {/* Timer de mort */}
      {isDead && (
        <div style={{
          position: "absolute", inset: 0,
          borderRadius: "50%",
          background: "rgba(0,0,0,0.8)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <span style={{
            fontSize: Math.max(6, iconSize * 0.36),
            fontFamily: "'Courier New', monospace",
            fontWeight: 900,
            color: remainSec <= 5 ? "#fbbf24" : "#ef4444",
            lineHeight: 1,
            animation: remainSec <= 5 ? "urgentPulse 0.6s ease-in-out infinite" : "none",
          }}>
            {remainSec}
          </span>
        </div>
      )}

      {/* Tooltip survol */}
      {hovered && (
        <div style={{
          position: "absolute",
          bottom: "calc(100% + 6px)",
          left: "50%",
          transform: "translateX(-50%)",
          background: "rgba(3,7,18,0.95)",
          border: `1px solid ${ring}44`,
          borderRadius: 4,
          padding: "3px 7px",
          whiteSpace: "nowrap",
          pointerEvents: "none",
          zIndex: 100,
          backdropFilter: "blur(6px)",
        }}>
          <div style={{ fontSize: 9, fontWeight: 700, color: ring, letterSpacing: 0.5 }}>
            {ROLE_LABELS[roleIndex]}
          </div>
          <div style={{ fontSize: 8, color: "#e2e8f0", marginTop: 1 }}>
            {player.player_name}
          </div>
          <div style={{ fontSize: 8, color: "#64748b" }}>
            {player.champion}
          </div>
          {isDead && (
            <div style={{ fontSize: 8, color: "#ef4444", marginTop: 1 }}>
              ☠ {remainSec}s
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const HERALD_SPAWN_SEC   = 15 * 60;  // 15:00
const HERALD_DESPAWN_SEC = 19 * 60 + 45; // ~19:45
const DRAKE_FIRST_SEC    = 5 * 60;   // 5:00
const DRAKE_RESPAWN_SEC  = 5 * 60;   // 5 min
const BARON_SPAWN_SEC    = 20 * 60;  // 20:00
const BARON_RESPAWN_SEC  = 6 * 60;   // 6 min
const ELDER_RESPAWN_SEC  = 6 * 60;

function nextRespawn(lastTakenSec, respawnDur, firstSpawn, matchSec) {
  if (lastTakenSec == null) {
    // Pas encore pris
    return matchSec < firstSpawn ? firstSpawn : null; // null = disponible maintenant
  }
  const next = lastTakenSec + respawnDur;
  return matchSec < next ? next : null;
}

function objectiveTimers(events, matchSec) {
  const last = { drake: null, elder: null, baron: null, herald: null };
  const drakesByTeam = { 1: 0, 2: 0 };
  let soulAt = null;
  for (const event of [...events].sort((a, b) => parseSec(a.time) - parseSec(b.time))) {
    const second = parseSec(event.time);
    if (second > matchSec) break;
    if (Object.hasOwn(last, event.type)) last[event.type] = second;
    if (event.type === "drake" && Object.hasOwn(drakesByTeam, event.team)) {
      drakesByTeam[event.team] += 1;
      if (drakesByTeam[event.team] === 4 && soulAt === null) soulAt = second;
    }
  }
  const drakeIsElder = soulAt !== null || last.elder !== null;
  return {
    drakesTaken: drakesByTeam[1] + drakesByTeam[2],
    drakeIsElder,
    drakeNext: drakeIsElder
      ? nextRespawn(last.elder, ELDER_RESPAWN_SEC, (soulAt ?? 0) + ELDER_RESPAWN_SEC, matchSec)
      : nextRespawn(last.drake, DRAKE_RESPAWN_SEC, DRAKE_FIRST_SEC, matchSec),
    heraldNext: last.herald !== null || matchSec >= HERALD_DESPAWN_SEC
      ? "GONE"
      : nextRespawn(null, 0, HERALD_SPAWN_SEC, matchSec),
    baronNext: nextRespawn(last.baron, BARON_RESPAWN_SEC, BARON_SPAWN_SEC, matchSec),
  };
}

function fmtCountdown(sec) {
  if (sec == null) return "UP";
  const remain = Math.max(0, Math.round(sec));
  const m = Math.floor(remain / 60);
  const s = remain % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/* ═══════════════════════════════════════════════════════════════
   OBJECTIVE TRACKER — carte des prochains spawns
═══════════════════════════════════════════════════════════════ */
export function ObjectiveTracker({ events = [], matchSec = 0 }) {
  const { drakesTaken, drakeIsElder, drakeNext, heraldNext, baronNext } = useMemo(
    () => objectiveTimers(events, matchSec), [events, matchSec],
  );

  const Pill = ({ icon, label, value, color, dim }) => (
    <div style={{
      display: "flex", alignItems: "center", gap: 5,
      padding: "4px 8px", borderRadius: 4,
      background: "rgba(2,6,23,0.82)",
      border: `1px solid ${dim ? "rgba(255,255,255,0.06)" : color + "55"}`,
      boxShadow: dim ? "none" : `0 0 10px ${color}22, inset 0 0 0 1px ${color}18`,
      opacity: dim ? 0.45 : 1,
      minWidth: 62,
    }}>
      {typeof icon === "string" && /^https?:/.test(icon) ? (
        <img
          src={icon}
          alt={label}
          style={{ width: 14, height: 14, objectFit: "contain", filter: dim ? "grayscale(1)" : "none" }}
          onError={(e) => { e.currentTarget.style.display = "none"; }}
        />
      ) : (
        <span style={{ fontSize: 13, lineHeight: 1, filter: dim ? "grayscale(1)" : "none" }}>{icon}</span>
      )}
      <div style={{ display: "flex", flexDirection: "column", lineHeight: 1.1 }}>
        <span style={{ fontSize: 8, fontWeight: 700, letterSpacing: 0.8, color: "rgba(255,255,255,0.5)", textTransform: "uppercase" }}>{label}</span>
        <span style={{
          fontSize: 11, fontWeight: 800, fontFamily: "'Chakra Petch', 'Courier New', monospace",
          color: value === "UP" ? color : "var(--text-1, #f8fafc)",
          fontVariantNumeric: "tabular-nums",
          textShadow: value === "UP" ? `0 0 6px ${color}` : "none",
        }}>
          {value === "UP" ? "UP" : value === "GONE" ? "—" : fmtCountdown(value - matchSec)}
        </span>
      </div>
    </div>
  );

  return (
    <div style={{
      display: "flex", gap: 6, alignItems: "center", justifyContent: "center",
      padding: "4px 0",
    }}>
      <Pill
        icon={CDRAGON_URLS.herald}
        label="Herald"
        value={heraldNext}
        color="#6366f1"
        dim={heraldNext === "GONE"}
      />
      <Pill
        icon={
          drakeIsElder
            ? CDRAGON_URLS.drake_elder
            : CDRAGON_URLS[`drake_${getDrakeKind(drakesTaken)}`]
        }
        label={drakeIsElder ? "Elder" : "Drake"}
        value={drakeNext}
        color={drakeIsElder ? "#a855f7" : "#f97316"}
      />
      <Pill
        icon={CDRAGON_URLS.baron}
        label="Baron"
        value={baronNext}
        color="#eab308"
        dim={matchSec < BARON_SPAWN_SEC - 30}
      />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   OBJECTIVE SCOREBOARD — pile d'icônes (tours, drakes, inhibs)
═══════════════════════════════════════════════════════════════ */
export function ObjectiveScoreboard({ events = [], teamNum = 1, side = "left" }) {
  const data = useMemo(() => {
    const towers = [], drakes = [], inhibs = [];
    let baron = 0, herald = 0, elder = 0;
    events.forEach(ev => {
      if (ev.team !== teamNum) return;
      if (TOWER_DESTRUCTION_EVENTS.has(ev.type)) towers.push(ev);
      else if (ev.type === "drake") drakes.push(ev);
      else if (ev.type === "elder") elder += 1;
      else if (ev.type === "inhibitor") inhibs.push(ev);
      else if (ev.type === "baron") baron += 1;
      else if (ev.type === "herald") herald += 1;
    });
    return { towers, drakes, inhibs, baron, herald, elder };
  }, [events, teamNum]);

  const color = teamNum === 1 ? "#3b82f6" : "#ef4444";
  const align = side === "left" ? "flex-end" : "flex-start";

  const Row = ({ icon, count, max, filledColor, title, showItems }) => (
    <div
      title={title}
      style={{
        display: "flex", alignItems: "center", gap: 4,
        justifyContent: align, flexDirection: side === "left" ? "row-reverse" : "row",
      }}
    >
      {typeof icon === "string" && /^https?:/.test(icon) ? (
        <img
          src={icon}
          alt=""
          style={{ width: 13, height: 13, objectFit: "contain", filter: `drop-shadow(0 0 2px ${filledColor}aa)` }}
          onError={(e) => { e.currentTarget.style.display = "none"; }}
        />
      ) : (
        <span style={{ fontSize: 11, lineHeight: 1 }}>{icon}</span>
      )}
      <div style={{ display: "flex", gap: 2 }}>
        {Array.from({ length: max }).map((_, i) => (
          <div key={i} style={{
            width: 7, height: 7, borderRadius: 1,
            background: i < count ? filledColor : "rgba(255,255,255,0.08)",
            border: `1px solid ${i < count ? filledColor : "rgba(255,255,255,0.12)"}`,
            boxShadow: i < count ? `0 0 4px ${filledColor}88` : "none",
          }} />
        ))}
      </div>
    </div>
  );

  const DrakeIcons = () => {
    const items = [...data.drakes];
    if (data.elder > 0) items.push({ type: "elder" });
    if (!items.length) return null;

    return (
      <div style={{
        display: "flex", alignItems: "center", gap: 3,
        justifyContent: align, flexDirection: side === "left" ? "row-reverse" : "row",
        flexWrap: "wrap", maxWidth: 70,
      }}>
        {items.map((d, i) => {
          // Index global : drakes neutres puis elder
          const url = d.type === "elder"
            ? CDRAGON_URLS.drake_elder
            : CDRAGON_URLS[`drake_${getDrakeKind(i)}`];
          return (
            <img
              key={i}
              src={url}
              alt={d.type}
              style={{
                width: 16, height: 16,
                filter: `drop-shadow(0 0 3px ${color}aa)`,
                objectFit: "contain",
              }}
              onError={(e) => { e.currentTarget.style.display = "none"; }}
            />
          );
        })}
      </div>
    );
  };

  return (
    <div style={{
      display: "flex", flexDirection: "column", gap: 6,
      padding: "8px 10px",
      minWidth: 100,
      background: "linear-gradient(180deg, rgba(2,6,23,0.88), rgba(2,6,23,0.72))",
      border: `1px solid ${color}33`,
      borderRadius: 6,
      boxShadow: `inset 0 0 0 1px rgba(255,255,255,0.03), 0 4px 18px rgba(0,0,0,0.6)`,
      alignItems: align,
    }}>
      <Row
        icon={CDRAGON_URLS.tower}
        count={data.towers.length}
        max={11}
        filledColor={color}
        title={`${data.towers.length} / 11 tours`}
      />
      <Row
        icon={CDRAGON_URLS.inhibitor}
        count={data.inhibs.length}
        max={3}
        filledColor="#22d3ee"
        title={`${data.inhibs.length} / 3 inhibiteurs`}
      />
      <DrakeIcons />
      {(data.baron > 0 || data.herald > 0) && (
        <div style={{
          display: "flex", gap: 4, justifyContent: align,
          flexDirection: side === "left" ? "row-reverse" : "row",
        }}>
          {Array.from({ length: data.herald }).map((_, i) => (
            <img
              key={`h${i}`}
              src={CDRAGON_URLS.herald}
              alt="herald"
              style={{ width: 14, height: 14, objectFit: "contain", filter: "drop-shadow(0 0 3px #6366f1aa)" }}
              onError={(e) => { e.currentTarget.style.display = "none"; }}
            />
          ))}
          {Array.from({ length: data.baron }).map((_, i) => (
            <img
              key={`b${i}`}
              src={CDRAGON_URLS.baron}
              alt="baron"
              style={{ width: 14, height: 14, objectFit: "contain", filter: "drop-shadow(0 0 3px #eab308aa)" }}
              onError={(e) => { e.currentTarget.style.display = "none"; }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════
   MINIMAP — COMPOSANT PRINCIPAL
═══════════════════════════════════════════════════════════════ */
export default function MiniMap({
  leftStats     = [],
  rightStats    = [],
  leftNum       = 1,
  rightNum      = 2,
  visibleEvents = [],
  movementEvents = visibleEvents,
  vision = 0, waves,
  endSec        = 3600,
  matchSec      = 0,
  size          = 160,
  maxIconSize   = Infinity,
}) {
  const isLeftBlue  = leftNum  === 1 || leftNum  === 100;
  const isRightBlue = rightNum === 1 || rightNum === 100;

  const mapEvents = useMemo(() => enrichMapEvents(movementEvents), [movementEvents]);
  const enrichedEvents = useMemo(() => mapEvents.filter(event => event.second <= matchSec), [mapEvents, matchSec]);

  const movement = useMemo(() => simulateMapMovement({
    points: POS,
    events: mapEvents,
    teams: [[leftNum, leftStats], [rightNum, rightStats]],
    endSec,
  }), [mapEvents, leftNum, leftStats, rightNum, rightStats, endSec]);

  const iconSize = Math.min(maxIconSize, Math.round(size * 0.12));
  const championIconSize = Math.round(iconSize * 0.62);
  const wave = waves?.findLast(row => row[0] <= matchSec);
  const sight = [];
  const wards = [];
  for (const [team, players] of [[leftNum, leftStats], [rightNum, rightStats]]) {
    if (vision && team !== vision) continue;
    players.forEach((player, index) => {
      const path = movement[team + ":" + index];
      if (vision && !activeDeathAt(path.deaths, matchSec)) sight.push({...movementPosition(path, matchSec), r: 12});
      for (const [start, x, y, end] of player.wards ?? []) {
        if (start <= matchSec && matchSec < end) {
          wards.push({team, x, y});
          sight.push({x, y, r: 14});
        }
      }
    });
  }
  const maskId = React.useId().replace(/:/g, "");

  // Icônes d'événements récents (fenêtre 8s)
  const mapIcons = useMemo(() =>
    enrichedEvents.filter(ev => {
      const evSec = parseSec(ev.time);
      return (
        matchSec >= evSec &&
        matchSec <= evSec + 8 &&
        !TOWER_DESTRUCTION_EVENTS.has(ev.type) && ev.type !== "inhibitor" &&
        EVENT_ICONS[ev.type] &&
        ev.mapX != null
      );
    }),
    [enrichedEvents, matchSec]
  );

  // Pings (fenêtre 3s)
  const pingEvents = useMemo(() =>
    enrichedEvents.filter(ev => {
      const evSec = parseSec(ev.time);
      return matchSec >= evSec && matchSec <= evSec + 3 && ev.mapX != null;
    }),
    [enrichedEvents, matchSec]
  );

  // Flash global déclenché par objectif majeur récent
  const majorFlash = useMemo(() => {
    const recent = enrichedEvents.find(ev => {
      const age = matchSec - parseSec(ev.time);
      return age >= 0 && age < 2 && MAJOR_OBJECTIVES.has(ev.type);
    });
    if (!recent) return null;
    return {
      baron:  "#eab308",
      elder:  "#a855f7",
      drake:  "#f97316",
      herald: "#6366f1",
    }[recent.type] || null;
  }, [enrichedEvents, matchSec]);

  // ── Objectifs neutres UP : Herald / Drake / Elder / Baron ─────────
  // Affichage persistant sur la fosse tant qu'aucun event ne les a pris.
  const neutral = useMemo(() => objectiveTimers(visibleEvents, matchSec), [visibleEvents, matchSec]);

  const standingStructures = useMemo(() => {
    const fallen = new Map(enrichedEvents.filter(event => event.destroyedStructure)
      .map(event => [event.destroyedStructure, event]));
    const legacyFinish = enrichedEvents.find(event => event.type === "game_end" && !event.structure_id);
    if (legacyFinish?.destroyedStructure) {
      for (const index of [1, 2]) {
        fallen.set(`${legacyFinish.destroyedStructure}-tower-${index}`, legacyFinish);
      }
    }
    return STRUCTURE_MARKERS.filter(structure => {
      const event = fallen.get(structure.key);
      return !event || (structure.kind === "inhibitor" && matchSec >= event.second + (event.respawn_seconds ?? 300));
    });
  }, [enrichedEvents, matchSec]);

  if (vision) standingStructures.forEach(s => {
    if (s.side === (vision === 1 ? "blue" : "red")) sight.push({...s, r: 10});
  });
  const seen = (team, i) => {
    if (!vision || team === vision) return true;
    const pos = movementPosition(movement[team + ":" + i], matchSec);
    return sight.some(s => Math.hypot(s.x - pos.x, s.y - pos.y) <= s.r);
  };
  return (
    <div style={{
      position: "relative",
      width: size, height: size,
      flexShrink: 0,
      borderRadius: 4,
      overflow: "hidden",
      border: "1px solid rgba(34,197,94,0.35)",
      boxShadow: majorFlash
        ? `0 0 0 1px ${majorFlash}, 0 0 24px ${majorFlash}88, 0 0 60px ${majorFlash}44, inset 0 0 30px ${majorFlash}22`
        : "0 0 0 1px rgba(0,0,0,0.9), 0 0 18px rgba(34,197,94,0.18), 0 4px 28px rgba(0,0,0,0.85), inset 0 0 0 1px rgba(255,255,255,0.04)",
      transition: "box-shadow 0.4s ease",
      clipPath: "polygon(0 8px, 8px 0, calc(100% - 8px) 0, 100% 8px, 100% calc(100% - 8px), calc(100% - 8px) 100%, 8px 100%, 0 calc(100% - 8px))",
    }}>

      {/* Coins HUD esports */}
      {[
        { style: { top: 4, left: 4, borderTop: "2px solid #22C55E", borderLeft: "2px solid #22C55E" } },
        { style: { top: 4, right: 4, borderTop: "2px solid #22C55E", borderRight: "2px solid #22C55E" } },
        { style: { bottom: 4, right: 4, borderBottom: "2px solid #22C55E", borderRight: "2px solid #22C55E" } },
        { style: { bottom: 4, left: 4, borderBottom: "2px solid #22C55E", borderLeft: "2px solid #22C55E" } },
      ].map((c, i) => (
        <div key={i} style={{
          position: "absolute",
          width: 16, height: 16,
          pointerEvents: "none",
          zIndex: 30,
          opacity: 0.9,
          filter: "drop-shadow(0 0 3px #22C55Eaa)",
          ...c.style,
        }} />
      ))}

      {/* Fond de carte */}
      <img src={mapBg} alt="map" style={{
        position: "absolute", inset: 0,
        width: "100%", height: "100%",
        objectFit: "cover", display: "block",
        pointerEvents: "none",
      }} />

      {/* Vignette bords */}
      <div style={{
        position: "absolute", inset: 0,
        background: "radial-gradient(ellipse at center, transparent 52%, rgba(0,0,0,0.52) 100%)",
        pointerEvents: "none", zIndex: 2,
      }} />

      {/* Pings */}
      {pingEvents.map((ev, i) => (
        <PingEffect
          key={`ping-${i}-${parseSec(ev.time)}`}
          x={ev.mapX} y={ev.mapY}
          size={size}
          color={EVENT_PING_COLOR[ev.type] || "#fff"}
          id={i}
        />
      ))}

      {standingStructures.map(structure => {
        const { key, kind, side, x, y } = structure;
        const isTower = kind === "tower" || kind === "nexus_tower";
        const labels = { tower: "Tour de lane", nexus_tower: "Tour du Nexus", inhibitor: "Inhibiteur", nexus: "Nexus" };
        const label = `${labels[kind]} ${side === "blue" ? "bleu" : "rouge"}`;
        const tint = side === "blue" ? "#3b82f6" : "#ef4444";
        const sz = Math.round(iconSize * (kind === "nexus" ? 0.69 : kind === "inhibitor" ? 0.48 : 0.59));
        return (
          <div key={key} data-tower={isTower ? key : undefined} data-structure={key} role="img" aria-label={label} style={{
            position: "absolute",
            left: `${x}%`, top: `${y}%`,
            transform: "translate(-50%, -50%)",
            width: sz, height: sz,
            zIndex: 18,
            pointerEvents: "none",
            filter: `drop-shadow(0 0 4px ${tint}) drop-shadow(0 0 2px ${tint}aa) drop-shadow(0 0 1px rgba(0,0,0,0.9))`,
          }}>
            <img
              src={CDRAGON_URLS[isTower ? "tower" : kind]}
              alt=""
              style={{ width: "100%", height: "100%", objectFit: "contain" }}
              onError={(e) => { e.currentTarget.style.display = "none"; }}
            />
          </div>
        );
      })}

      {/* Objectifs neutres UP — icône persistante sur la fosse */}
      {(() => {
        const items = [];
        if (neutral.heraldNext === null) items.push({
          key: "herald-up", x: POS.herald.x, y: POS.herald.y,
          imgUrl: CDRAGON_URLS.herald, fallback: "🔮", color: "#6366f1",
        });
        if (neutral.baronNext === null) items.push({
          key: "baron-up", x: POS.baron.x, y: POS.baron.y,
          imgUrl: CDRAGON_URLS.baron, fallback: "👑", color: "#eab308",
        });
        if (neutral.drakeNext === null) {
          const nextKind = neutral.drakeIsElder
            ? "elder"
            : getDrakeKind(neutral.drakesTaken);
          items.push({
            key: "drake-up", x: POS.drake.x, y: POS.drake.y,
            imgUrl: neutral.drakeIsElder ? CDRAGON_URLS.drake_elder : CDRAGON_URLS[`drake_${nextKind}`],
            fallback: neutral.drakeIsElder ? "🟣" : "🐉",
            color: neutral.drakeIsElder ? "#a855f7" : "#f97316",
          });
        }
        return items.map(it => (
          <div key={it.key} style={{
            position: "absolute",
            left: `${it.x}%`, top: `${it.y}%`,
            transform: "translate(-50%, -50%)",
            width: Math.round(iconSize * 0.95),
            height: Math.round(iconSize * 0.95),
            display: "flex", alignItems: "center", justifyContent: "center",
            zIndex: 22,
            pointerEvents: "none",
            filter: `drop-shadow(0 0 4px ${it.color}cc) drop-shadow(0 0 2px rgba(0,0,0,0.95))`,
            animation: "objUpPulse 2.4s ease-in-out infinite",
          }}>
            <img
              src={it.imgUrl}
              alt=""
              style={{ width: "100%", height: "100%", objectFit: "contain" }}
              onError={(e) => {
                // fallback emoji si l'asset 404
                const span = document.createElement("span");
                span.textContent = it.fallback;
                span.style.fontSize = `${Math.round(iconSize * 0.8)}px`;
                e.currentTarget.replaceWith(span);
              }}
            />
          </div>
        ));
      })()}

      {/* Icônes événements */}
      {mapIcons.map((ev, i) => {
        const evSec = parseSec(ev.time);
        const age   = matchSec - evSec;
        // Index drake si applicable (pour choisir le bon kind)
        let drakeIndex = null;
        if (ev.type === "drake") {
          drakeIndex = enrichedEvents.filter(e =>
            e.type === "drake" && parseSec(e.time) <= evSec
          ).length - 1;
        }
        const sz = Math.round(iconSize * 0.85);
        return (
          <div key={`ev-${i}-${evSec}`} style={{
            position: "absolute",
            left: `${ev.mapX}%`, top: `${ev.mapY}%`,
            transform: "translate(-50%, -50%)",
            width: sz, height: sz,
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: sz,
            zIndex: 25,
            pointerEvents: "none",
            filter: "drop-shadow(0 0 4px rgba(0,0,0,0.95))",
            opacity: Math.max(0, 1 - age / 8),
            transition: "opacity 0.5s",
            animation: age < 0.5 ? "mapIconPop 0.35s cubic-bezier(0.34,1.56,0.64,1)" : "none",
          }}>
            <EventIcon type={ev.type} size={sz} drakeIndex={drakeIndex} />
          </div>
        );
      })}

      {waves?.length > 0 && <svg viewBox="0 0 100 100" aria-hidden="true"
        style={{position:"absolute", inset:0, width:"100%", pointerEvents:"none", zIndex:9}}>
        {vision !== 0 && <>
          <defs><mask id={maskId}>
            <rect width="100" height="100" fill="white" />
            {sight.map((s, i) => <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="black" />)}
          </mask></defs>
          <rect width="100" height="100" fill="#030613" opacity=".66" mask={"url(#"+maskId+")"} />
        </>}
        {wards.map((w, i) => <circle key={i} cx={w.x} cy={w.y} r=".65" stroke="#090e18"
          strokeWidth=".25" fill={w.team === 1 ? "#83e3ff" : "#ff9288"} />)}
        {wave && matchSec >= 90 && [1,3,5].map(i => <g key={i} transform={"translate("+wave[i]+" "+wave[i+1]+")"}>
          <path d="M-3 2 L-1 0 L-1 2 Z" fill="#70caff" stroke="#001329" strokeWidth=".25" />
          <path d="M3 -2 L1 0 L1 -2 Z" fill="#ff7282" stroke="#35000d" strokeWidth=".25" />
        </g>)}
      </svg>}
      {/* Équipe gauche */}
      {leftStats.map((p, i) => seen(leftNum, i) && (
        <ChampionAvatar
          key={`L-${i}`}
          player={p} roleIndex={i}
          isBlue={isLeftBlue}
          matchSec={matchSec}
          trajectory={movement[leftNum + ":" + i]}
          size={size} iconSize={championIconSize}
        />
      ))}

      {/* Équipe droite */}
      {rightStats.map((p, i) => seen(rightNum, i) && (
        <ChampionAvatar
          key={`R-${i}`}
          player={p} roleIndex={i}
          isBlue={isRightBlue}
          matchSec={matchSec}
          trajectory={movement[rightNum + ":" + i]}
          size={size} iconSize={championIconSize}
        />
      ))}

      <style>{`
        @keyframes mapIconPop {
          from { transform: translate(-50%,-50%) scale(0.3); opacity: 0; }
          to   { transform: translate(-50%,-50%) scale(1);   opacity: 1; }
        }
        @keyframes pingExpand {
          from { transform: translate(-50%,-50%) scale(0.5); opacity: 0.85; }
          to   { transform: translate(-50%,-50%) scale(2.8); opacity: 0; }
        }
        @keyframes urgentPulse {
          0%,100% { color: #fbbf24; transform: scale(1); }
          50%     { color: #f97316; transform: scale(1.18); }
        }
        @keyframes objUpPulse {
          0%,100% { transform: translate(-50%,-50%) scale(1);    opacity: 0.95; }
          50%     { transform: translate(-50%,-50%) scale(1.18); opacity: 1; }
        }
      `}</style>
    </div>
  );
}
