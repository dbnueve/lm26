import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Coins } from "@phosphor-icons/react";
import {
  SPEEDS, TICK_MS, KILL_TYPES, parseSec, fmtTime,
} from "./timelineHelpers";
import { _ddVersion, toDDragonKey } from "./ddHelpers";
import TeamLogo from "./TeamLogo";
import "./MatchBroadcast.css";
import TimelineEventRow from "./TimelineEventRow";
import TimelineKillCounter from "./TimelineKillCounter";
import MatchItemSlots, { purchaseSecond } from "./MatchItemSlots";
import MiniMap, { EventIcon, ObjectiveTracker, getDrakeKind } from "./MiniMap";
import { activeDeathAt, playerDeathWindows } from "./mapMovement";

const OBJECTIVE_LABELS = {
  tower: "Tours",
  baron: "Barons",
  herald: "Hérauts",
  inhibitor: "Inhibiteurs",
};

const DRAKE_LABELS = {
  infernal: "Dragon infernal", mountain: "Dragon des montagnes", ocean: "Dragon des océans",
  cloud: "Dragon des nuages", hextech: "Dragon hextech", chemtech: "Dragon techno-chimique",
};

function DrakeCaptures({ captures, abbr }) {
  if (!captures.length) return null;
  return (
    <span className="broadcast-drake-captures" role="group" aria-label={`Dragons pris par ${abbr}`}>
      {captures.map(({ type, time, drakeIndex }, index) => {
        const label = type === "elder" ? "Dragon ancestral" : DRAKE_LABELS[getDrakeKind(drakeIndex)];
        return (
          <span key={index} className="broadcast-drake-icon" role="img" aria-label={label} title={`${label} · ${time}`}>
            <span aria-hidden="true"><EventIcon type={type} size={16} drakeIndex={drakeIndex}
              style={{ width: "var(--broadcast-drake-size)", height: "var(--broadcast-drake-size)" }} /></span>
          </span>
        );
      })}
    </span>
  );
}

function ObjectiveTotals({ events, teamNum }) {
  const counts = {};
  for (const event of events) {
    if (event.team !== teamNum) continue;
    const type = ["first_tower", "nexus_tower"].includes(event.type) ? "tower" : event.type;
    if (Object.hasOwn(OBJECTIVE_LABELS, type)) counts[type] = (counts[type] || 0) + 1;
  }

  return (
    <div className="broadcast-objective-totals" role="group" aria-label="Objectifs capturés">
      {Object.entries(OBJECTIVE_LABELS).map(([type, label], index) => {
        const count = counts[type] || 0;
        if (index >= 2 && !count) return null;
        return (
          <span key={type} title={`${label} : ${count}`}>
            <span aria-hidden="true"><EventIcon type={type} size={13} /></span>
            <span className="sr-only">{label} </span>{count}
          </span>
        );
      })}
    </div>
  );
}
function getLivePlayerScores(events) {
  const score = new Map();
  const update = (team, position, field) => {
    if (!position) return;
    const key = `${team}:${position}`;
    const player = score.get(key) || { k: 0, d: 0, a: 0 };
    player[field] += 1;
    score.set(key, player);
  };
  for (const event of events) {
    if (!KILL_TYPES.has(event.type)) continue;
    update(event.team, event.killer_position, "k");
    update(3 - event.team, event.victim_position, "d");
    for (const position of event.assist_positions ?? []) update(event.team, position, "a");
  }
  return score;
}

const economyAt = (player, matchSec) => player?.gold_timeline
  ?.findLast(sample => sample.minute * 60 <= matchSec);

function farmAt(total, matchSec, endSec, deaths, position) {
  if (!Number.isFinite(total)) return "—";
  if (matchSec >= endSec) return total;
  const start = position === "JUNGLE" ? 90 : 98;
  const timeFarming = second => Math.max(0, second - start) - deaths.reduce(
    (lost, death) => lost + Math.max(0, Math.min(second, death.respawnSec) - Math.max(start, death.deathSec)), 0
  );
  return Math.floor(total * Math.max(0, timeFarming(matchSec)) / Math.max(1, timeFarming(endSec)));
}

function TeamScoreboard({ stats, opponents, abbr, teamNum, side, liveScore, assistsAvailable, deaths, done, matchSec, endSec, frame }) {
  return (
    <section className={`broadcast-roster broadcast-roster-${side}`} aria-label={`Tableau des joueurs ${abbr || side}`}>
      <div className="broadcast-player-grid broadcast-roster-heading">
        <strong className="broadcast-player-identity">{abbr}</strong>
        <span className="broadcast-player-kda">K/D/A</span>
        <span className="broadcast-player-cs" title="Farm estimé pendant la lecture, total simulé à la fin">CS</span>
        <span className="broadcast-player-gold" title="Écart d’or gagné face au même poste">Δ Or</span>
      </div>
      <div className="broadcast-roster-list">
        {stats.map((p, i) => {
          const live = liveScore.get(`${teamNum}:${p.position}`) || { k: 0, d: 0, a: 0 };
          const opponent = p.position ? opponents.find(player => player.position === p.position) : null;
          const ownEconomy = done ? p.gold_timeline?.at(-1) : economyAt(p, matchSec);
          const opposingEconomy = done ? opponent?.gold_timeline?.at(-1) : economyAt(opponent, matchSec);
          const slot = 1 + (teamNum - 1) * 5 + i;
          const ownGold = frame?.[slot] ?? ownEconomy?.gold_earned ?? ownEconomy?.gold;
          const opponentGold = frame && opponent ? frame[1 + (2 - teamNum) * 5 + opponents.indexOf(opponent)]
            : opposingEconomy?.gold_earned ?? opposingEconomy?.gold;
          const delta = Number.isFinite(ownGold) && Number.isFinite(opponentGold) ? ownGold - opponentGold : null;
          const difference = delta === null ? "—" : `${delta > 0 ? "+" : ""}${delta}`;
          const purchase = p.item_timeline?.findLast(entry => purchaseSecond(entry) <= matchSec);
          const wallet = frame ? ownGold - (purchase?.spent ?? 0)
            : Number.isFinite(purchase?.gold_available) && purchaseSecond(purchase) > ownEconomy?.minute * 60
            ? purchase.gold_available : ownEconomy?.gold_available;
          let goldTooltip = delta === null ? "Écart d’or individuel indisponible" :
            `Écart d’or gagné face à ${opponent.player_name || opponent.position}${p.gold_reconstructed || opponent.gold_reconstructed ? " (reconstitué)" : ""}`;
          if (Number.isFinite(wallet)) goldTooltip += ` · ${wallet} PO disponibles`;
          const death = activeDeathAt(deaths[i], matchSec);
          const remaining = death ? Math.ceil(death.respawnSec - matchSec) : 0;
          return (
            <div key={p.position || i} className="broadcast-player-grid broadcast-player-row">
              {(p.champion || death) && (
                <span className="broadcast-player-portrait" data-dead={Boolean(death)}>
                  {p.champion && <img
                    src={`https://ddragon.leagueoflegends.com/cdn/${_ddVersion}/img/champion/${toDDragonKey(p.champion)}.png`}
                    alt={p.champion}
                    onError={e => { e.currentTarget.hidden = true; }}
                  />}
                  {death && <span className="broadcast-player-respawn" aria-label={`Réapparition dans ${remaining} s`}>{remaining}</span>}
                </span>
              )}
              <span className="broadcast-player-identity broadcast-player-name">{p.player_name || `J${i + 1}`}</span>
              {p.item_timeline && <div className="broadcast-player-items"><MatchItemSlots player={p} matchSec={matchSec} /></div>}
              <span className="broadcast-player-kda" aria-label="Éliminations, morts et assists">
                <span style={{ color: "var(--success)" }}>{done ? p.kills : live.k}</span>
                <span style={{ color: "var(--text-2)" }}>/</span>
                <span style={{ color: "var(--danger)" }}>{done ? p.deaths : live.d}</span>
                <span style={{ color: "var(--text-2)" }}>/</span>
                <span style={{ color: "var(--accent)" }}>{done ? p.assists : assistsAvailable ? live.a : "—"}</span>
              </span>
              <span className="broadcast-player-cs">{frame?.[slot + 10] ?? ownEconomy?.cs ?? farmAt(p.cs, matchSec, endSec, deaths[i], p.position)}</span>
              <span className="broadcast-player-gold" title={goldTooltip}
                data-lead={delta > 0 ? "ahead" : delta < 0 ? "behind" : undefined}>
                {difference}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ─── MatchTimeline (composant principal) ────────────────────── */

/**
 * Props
 *   phases, events, goldTimeline     : données du match
 *   team1Abbr / team2Abbr            : abréviations
 *   team1Id / team2Id                : IDs pour TeamLogo
 *   team1Stats / team2Stats          : stats joueurs
 *   duration                         : durée en minutes
 *   onContinue                       : callback fin de timeline
 */
const MatchTimeline = ({
  phases = [], events = [], goldTimeline = [], economyFrames, waves,
  team1Abbr, team2Abbr,
  team1Id, team2Id,
  team1Stats = [], team2Stats = [],
  duration = 30,
  seriesLabel,
  onContinue,
}) => {
  const leftNum = 1;
  const rightNum = 2;
  const leftAbbr = team1Abbr;
  const rightAbbr = team2Abbr;
  const leftStats = team1Stats;
  const rightStats = team2Stats;

  const tc = useCallback((n) => n === 1 ? "#79baff" : "#ff8296", []);
  const tn = useCallback((n) => n === 1 ? team1Abbr : team2Abbr, [team1Abbr, team2Abbr]);

  const endSec = useMemo(() => {
    const endEv = events.find(e => e.type === "game_end");
    if (endEv) { const s = parseSec(endEv.time); if (s > 0) return s; }
    return Math.max(duration, 20) * 60;
  }, [events, duration]);

  const [feedFilter,setFeedFilter] = useState("all");
  const [matchSec, setMatchSec] = useState(0);
  const [vision, setVision] = useState(0);
  const frame = economyFrames?.findLast(row => row[0] <= matchSec);
  const [playing, setPlaying]   = useState(true);
  const [done, setDone]         = useState(false);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [revealedEnd, setRevealedEnd] = useState(false);

  const intervalRef = useRef(null);
  const feedRef = useRef(null);
  const mapRef = useRef(null);
  const [mapSize, setMapSize] = useState(320);

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.floor(entry.contentRect.width);
      if (width > 0) setMapSize(width);
    });
    observer.observe(mapRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!playing || done) {
      if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
      return;
    }
    intervalRef.current = setInterval(() => {
      setMatchSec(s => {
        const next = s + SPEEDS[speedIdx].step;
        if (next >= endSec) { setDone(true); setPlaying(false); return endSec; }
        return next;
      });
    }, TICK_MS);
    return () => { if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; } };
  }, [playing, done, speedIdx, endSec]);

  const seek = useCallback(second => {
    if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
    setMatchSec(Math.max(0, Math.min(second, endSec))); setDone(second >= endSec); setPlaying(false);
  }, [endSec]);
  const handleSkip = () => seek(endSec);
  useEffect(() => {
    if (done) setRevealedEnd(true);
  }, [done]);

  const sortedEvents = useMemo(
    () => [...events].sort((a, b) => parseSec(a.time) - parseSec(b.time)),
    [events]
  );

  const visibleEvents = useMemo(
    () => sortedEvents.filter(e => parseSec(e.time) <= matchSec),
    [sortedEvents, matchSec]
  );
  const feedEvents = visibleEvents.filter(e => feedFilter==="all" ||
    (feedFilter==="kills" ? KILL_TYPES.has(e.type) :
      ["tower","first_tower","inhibitor","nexus","baron","herald","drake","elder"].includes(e.type)));
  const liveScore = useMemo(() => getLivePlayerScores(visibleEvents), [visibleEvents]);
  const leftDeaths = useMemo(() => leftStats.map((player, index) => playerDeathWindows(sortedEvents, leftNum, player, index)), [leftStats, sortedEvents, leftNum]);
  const rightDeaths = useMemo(() => rightStats.map((player, index) => playerDeathWindows(sortedEvents, rightNum, player, index)), [rightStats, sortedEvents, rightNum]);
  const capturedDrakes = useMemo(() => {
    let elementalIndex = 0;
    return visibleEvents.filter(event => event.type === "drake" || event.type === "elder")
      .map(event => ({ ...event, drakeIndex: event.type === "drake" ? elementalIndex++ : null }));
  }, [visibleEvents]);
  const assistsAvailable = useMemo(() => events.some(event => Array.isArray(event.assist_positions)), [events]);

  const leftKills = useMemo(
    () => visibleEvents.filter(e => KILL_TYPES.has(e.type) && e.team === leftNum).length,
    [visibleEvents, leftNum]
  );
  const rightKills = useMemo(
    () => visibleEvents.filter(e => KILL_TYPES.has(e.type) && e.team === rightNum).length,
    [visibleEvents, rightNum]
  );

  const { leftG, rightG, goldDiff, goldLeader } = useMemo(() => {
    if (!goldTimeline || goldTimeline.length === 0) return { leftG: 0, rightG: 0, goldDiff: 0, goldLeader: null };
    const curMin = done ? goldTimeline.length - 1 : Math.min(Math.floor(matchSec / 60), goldTimeline.length - 1);
    const entry  = goldTimeline[curMin] || goldTimeline[goldTimeline.length - 1];
    const sum = (a, b) => a + b;
    const g1 = frame ? frame.slice(1, 6).reduce(sum, 0) : entry.g1 || 0;
    const g2 = frame ? frame.slice(6, 11).reduce(sum, 0) : entry.g2 || 0;
    const lG = leftNum === 1 ? g1 : g2;
    const rG = leftNum === 1 ? g2 : g1;
    return {
      leftG:  lG,
      rightG: rG,
      goldDiff:   Math.abs(lG - rG),
      goldLeader: lG >= rG ? "left" : "right",
    };
  }, [goldTimeline, matchSec, leftNum, done, frame]);

  const fmtGold = (g) => g >= 1000 ? `${(g / 1000).toFixed(1)}k` : `${g}`;

  // Auto-scroll feed
  const prevVisibleLen = useRef(0);
  useEffect(() => {
    if (visibleEvents.length > prevVisibleLen.current && feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
    prevVisibleLen.current = visibleEvents.length;
  }, [visibleEvents.length]);

  const goldSamples = goldTimeline.filter((entry, index) => (entry.second ?? (entry.minute ?? index) * 60) <= matchSec);
  const chartSamples = revealedEnd ? goldTimeline : goldSamples;
  const goldScale = Math.max(1000, ...chartSamples.map(entry => Math.abs(entry.g1 - entry.g2)));
  const turningPoints = useMemo(() => {
    if (!revealedEnd) return [];
    const swings = goldTimeline.slice(1).map((sample, index) => {
      const previous = goldTimeline[index];
      const minute = sample.minute ?? index + 1;
      const swing = sample.g1 - sample.g2 - (previous.g1 - previous.g2);
      const team = swing > 0 ? 1 : 2;
      const event = sortedEvents.findLast(entry => {
        const second = parseSec(entry.time);
        return entry.team === team && second > (previous.minute ?? index) * 60 && second <= minute * 60
          && (KILL_TYPES.has(entry.type) || ["tower", "first_tower", "drake", "herald", "baron", "elder"].includes(entry.type));
      });
      return { event, swing };
    });
    return swings.filter(point => point.event && point.swing)
      .sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing)).slice(0, 3);
  }, [goldTimeline, revealedEnd, sortedEvents]);

  return (
    <section className="match-broadcast" aria-label="Simulation de la partie">
      <div className="broadcast-stage">
        <header className="broadcast-hud">
          <div className="broadcast-side broadcast-side-blue">
            <div className="broadcast-team">
              <TeamLogo teamId={team1Id} abbr={leftAbbr} size={22} />
              <strong>{leftAbbr}</strong>
            </div>
            <div className="broadcast-metrics">
              <span className="broadcast-gold" aria-label={`Or ${leftAbbr} : ${leftG}`}><Coins size={15} weight="fill" aria-hidden="true" />{goldSamples.length ? fmtGold(leftG) : "—"}</span>
              <ObjectiveTotals events={visibleEvents} teamNum={leftNum} />
            </div>
          </div>
  
          <div className="broadcast-score">
            <span className="broadcast-status" data-playing={playing && !done}>
              {done ? "Terminé" : playing ? "En cours" : "En pause"}
            </span>
            <div className="broadcast-scoreline" aria-label={`Éliminations ${leftKills} à ${rightKills}`}>
              <div className="broadcast-score-group broadcast-score-group-blue">
                <TimelineKillCounter value={leftKills} color="var(--broadcast-blue)" />
              </div>
              <time>{fmtTime(matchSec)}</time>
              <div className="broadcast-score-group broadcast-score-group-red">
                <TimelineKillCounter value={rightKills} color="var(--broadcast-red)" />
              </div>
            </div>
            {seriesLabel && <span className="broadcast-status broadcast-series">{seriesLabel}</span>}
          </div>
  
          <div className="broadcast-side broadcast-side-red">
            <div className="broadcast-team">
              <TeamLogo teamId={team2Id} abbr={rightAbbr} size={22} />
              <strong>{rightAbbr}</strong>
            </div>
            <div className="broadcast-metrics">
              <span className="broadcast-gold" aria-label={`Or ${rightAbbr} : ${rightG}`}><Coins size={15} weight="fill" aria-hidden="true" />{goldSamples.length ? fmtGold(rightG) : "—"}</span>
              <ObjectiveTotals events={visibleEvents} teamNum={rightNum} />
            </div>
          </div>
          <div className="broadcast-objectives">
            <div className="broadcast-objective-captures broadcast-objective-captures-blue">
              <DrakeCaptures captures={capturedDrakes.filter(event => event.team === leftNum)} abbr={leftAbbr} />
            </div>
            <ObjectiveTracker events={visibleEvents} matchSec={matchSec} />
            <div className="broadcast-objective-captures broadcast-objective-captures-red">
              <DrakeCaptures captures={capturedDrakes.filter(event => event.team === rightNum)} abbr={rightAbbr} />
            </div>
          </div>
        </header>
        <TeamScoreboard
          stats={leftStats} opponents={rightStats} abbr={leftAbbr} side="blue" teamNum={leftNum}
          liveScore={liveScore} assistsAvailable={assistsAvailable}
          deaths={leftDeaths} frame={frame}
          done={done} matchSec={matchSec} endSec={endSec}
        />
        <div className="broadcast-map-cell">
          <div className="broadcast-map" ref={mapRef}>
            <MiniMap
              waves={waves} vision={vision}
              leftStats={leftStats}
              rightStats={rightStats}
              leftNum={leftNum}
              rightNum={rightNum}
              visibleEvents={visibleEvents}
              movementEvents={sortedEvents}
              endSec={endSec}
              matchSec={matchSec}
              size={mapSize}
              maxIconSize={50}
            />
          </div>
        </div>
        <TeamScoreboard
          stats={rightStats} opponents={leftStats} abbr={rightAbbr} side="red" teamNum={rightNum}
          liveScore={liveScore} assistsAvailable={assistsAvailable}
          deaths={rightDeaths} frame={frame}
          done={done} matchSec={matchSec} endSec={endSec}
        />
        {goldTimeline.length > 0 && <section className="broadcast-panel broadcast-economy" aria-label="Écart d’or">
          <h3>Écart d’or <span className="broadcast-lead" data-side={goldLeader}>
            {goldSamples.length === 0 ? "—" : goldDiff === 0 ? "Égalité" : `${goldLeader === "left" ? leftAbbr : rightAbbr} +${fmtGold(goldDiff)}`}
          </span></h3>
          <div className="broadcast-chart" role="group" aria-label="Revoir le match par minute">
            {chartSamples.map((sample, index) => {
              const delta = sample.g1 - sample.g2;
              const minute = sample.minute ?? index;
              const lead = delta === 0 ? "Égalité" : `${delta > 0 ? leftAbbr : rightAbbr} +${fmtGold(Math.abs(delta))}`;
              const label = `${sample.second != null ? fmtTime(sample.second) : minute + " min"} · ${lead}`;
              return <button type="button" key={minute} className="broadcast-chart-slot" aria-label={label} title={label}
                onClick={() => seek(sample.second ?? minute * 60)}>
                <i data-side={delta >= 0 ? "left" : "right"} style={{ height: `${Math.abs(delta) / goldScale * 50}%` }} />
              </button>;
            })}
          </div>
        </section>}

        <section className="broadcast-panel broadcast-events">
          <div className="v-head" style={{paddingRight:8}}><h3>Temps forts</h3>
              <select aria-label="Filtrer les temps forts" value={feedFilter} style={{padding:3,fontSize:12}}
                onChange={e => setFeedFilter(e.target.value)}>
                <option value="all">Tous</option><option value="kills">Éliminations</option><option value="objectives">Objectifs</option>
              </select>
            </div>
          {turningPoints.length > 0 && <div className="broadcast-turns" aria-label="Plus grands écarts d’or associés à un temps fort">
            {turningPoints.map(({ event, swing }) => (
              <button type="button" key={event.time} onClick={() => seek(parseSec(event.time))}
                title={event.description} aria-label={`Revoir ${event.time} · ${event.description}`}>
                {event.time} <span data-side={event.team === leftNum ? "left" : "right"} className="broadcast-lead">
                  +{fmtGold(Math.abs(swing))}
                </span>
              </button>
            ))}
          </div>}
          <div className="broadcast-feed" ref={feedRef} tabIndex={0} aria-label="Événements de la partie">
            {feedEvents.length === 0 && <p>Aucun événement pour le moment</p>}
            <AnimatePresence initial={false}>
              {feedEvents.map((item, index) => (
                <TimelineEventRow
                  key={`${item.type}-${item.time}-${index}`}
                  item={item}
                  tc={tc}
                  tn={tn}
                  drakeIndex={item.type === "drake" ? feedEvents.slice(0, index).filter(event => event.type === "drake").length : null}
                />
              ))}
            </AnimatePresence>
          </div>
        </section>

        <footer className="broadcast-transport">
          <input type="range" min={0} max={endSec} value={matchSec} aria-label="Position dans le replay"
            onChange={event => seek(Number(event.target.value))} />
          <div className="broadcast-controls" role="group" aria-label="Lecture de la simulation">
            {waves?.length > 0 && <button type="button" onClick={() => setVision(v => (v + 1) % 3)}
              title="Changer le point de vue de la carte">Vision · {[ "Tous", leftAbbr, rightAbbr ][vision]}</button>}
            {revealedEnd && endSec > 900 && <button type="button" onClick={() => seek(900)}>Revoir à 15 min</button>}
            {!done && <button type="button" onClick={() => setPlaying(prev => !prev)}>{playing ? "Pause" : "Reprendre"}</button>}
            {SPEEDS.map((speed, index) => (
              <button type="button" key={speed.label} aria-pressed={speedIdx === index} disabled={done}
                onClick={() => { setSpeedIdx(index); setPlaying(true); }}
              >{speed.label}</button>
            ))}
            {done ? (
              <motion.button type="button" className="btn-primary broadcast-result" onClick={onContinue}>
                Voir le résultat final →
              </motion.button>
            ) : <button type="button" onClick={handleSkip}>Aller à la fin</button>}
          </div>
        </footer>
      </div>
    </section>
  );
};

export default MatchTimeline;
