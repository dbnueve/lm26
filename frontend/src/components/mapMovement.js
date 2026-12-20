import { KILL_TYPES, parseSec } from "./timelineHelpers";

const ROLES = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];
const ROLE_ALIASES = { JGL: "JUNGLE", JNG: "JUNGLE", BOT: "ADC", SUP: "SUPPORT" };
const MAJORS = new Set(["drake", "elder", "herald", "baron"]);
const LANE_STRUCTURE_EVENTS = new Set(["tower", "first_tower", "inhibitor"]);
const TRAVEL_SPEED = 1.9;
const FARM_SPEED = 1.15;
const RETURN_SPEED = 2.35;
const LANE_PHASE_END = 840;
const FIRST_CAMP = 55;
const FIRST_SCUTTLER = 175;
const signposts = [
  ["spawn_blue", "blue_top_base", "blue_top_t2", "blue_top_t1", "blue_top_mid", "blue_top_push",
    "red_top_push", "red_top_mid", "red_top_t1", "red_top_t2", "red_top_base", "spawn_red"],
  ["spawn_blue", "blue_mid_base", "blue_mid_t1", "mid_river_blue", "blue_mid_center",
    "mid_river_red", "red_mid_t1", "red_mid_base", "spawn_red"],
  ["spawn_blue", "blue_nexus", "blue_mid_base"],
  ["spawn_red", "red_nexus", "red_mid_base"],
  ["blue_top_base", "blue_top_defence", "blue_nexus", "blue_bot_defence", "blue_bot_base"],
  ["red_top_base", "red_top_defence", "red_nexus", "red_bot_defence", "red_bot_base"],
  ["mid_river_blue", "blue_mid_front", "blue_mid_center", "red_mid_front", "mid_river_red"],
  ["blue_top_mid", "blue_top_farm", "blue_top_push", "blue_top_wave", "red_top_wave", "red_top_push"],
  ["red_top_mid", "red_top_farm", "red_top_push"],
  ["mid_river_blue", "blue_mid_farm", "blue_mid_front"],
  ["mid_river_red", "red_mid_farm", "red_mid_front"],
  ["blue_bot_t1", "blue_bot_farm", "blue_bot_mid", "blue_bot_wave", "red_bot_push"],
  ["red_bot_t1", "red_bot_farm", "red_bot_mid", "red_bot_wave", "red_bot_push"],
  ["spawn_blue", "blue_bot_base", "blue_bot_t2", "blue_bot_t1", "blue_bot_mid", "red_bot_push",
    "red_bot_mid", "red_bot_t1", "red_bot_t2", "red_bot_base", "spawn_red"],
  ["blue_top_mid", "scuttle_top", "baron", "red_top_mid"],
  ["scuttle_top", "blue_mid_center", "scuttle_bot", "drake", "red_bot_mid"],
  ["blue_bot_mid", "scuttle_bot"],
  ["blue_top_t1", "blue_gromp", "blue_bluebuff", "blue_wolves", "blue_mid_t1"],
  ["red_bot_t1", "red_gromp", "red_bluebuff", "red_wolves", "red_mid_t1"],
  ["blue_bluebuff", "scuttle_top"],
  ["red_bluebuff", "scuttle_bot"],
  ["blue_mid_t1", "blue_raptors", "blue_redbuff", "blue_krugs", "blue_bot_t1"],
  ["red_mid_t1", "red_raptors", "red_redbuff", "red_krugs", "red_top_t1"],
  ["blue_redbuff", "blue_drake_entry", "drake"],
  ["red_bluebuff", "red_drake_entry", "scuttle_bot", "drake"],
  ["blue_bot_mid", "blue_drake_cover", "blue_drake_entry"],
  ["red_bot_mid", "red_drake_cover", "red_drake_entry"],
  ["blue_bluebuff", "blue_baron_entry", "scuttle_top", "baron"],
  ["red_redbuff", "red_baron_entry", "baron"],
  ["blue_top_mid", "blue_baron_cover", "blue_baron_entry"],
  ["red_top_mid", "red_baron_cover", "red_baron_entry"],
];

const LANE_APPROACHES = {
  TOP: ["top_base", "top_t2", "top_t1", "top_mid"],
  MID: ["mid_base", "mid_t1"],
  BOT: ["bot_base", "bot_t2", "bot_t1", "bot_mid"],
};

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const roleOf = value => ROLE_ALIASES[value?.toUpperCase()] || value?.toUpperCase();
const teamOf = value => value === 100 ? 1 : value === 200 ? 2 : value;
const sideOf = team => team === 1 ? "blue" : "red";
const interpolate = (a, b, weight) => ({
  x: a.x + (b.x - a.x) * weight,
  y: a.y + (b.y - a.y) * weight,
});

export function deathTimerAt(second) {
  const minute = second / 60;
  if (minute >= 45) return Math.min(90, 58 + Math.floor((minute - 45) * 2.5));
  if (minute >= 30) return 28 + Math.floor((minute - 30) * 2);
  if (minute >= 15) return 10 + Math.floor((minute - 15) * 1.2);
  return 10;
}

function isParticipant(event, type, player, role) {
  return roleOf(event[type + "_position"] || event[type + "_role"]) === role
    || Boolean(player.champion && event[type + "_champion"] === player.champion);
}

export function playerDeathWindows(events, team, player, index, deathTimer = deathTimerAt) {
  const deaths = [];
  const role = roleOf(player.position) || ROLES[index];
  for (const event of events) {
    if (!KILL_TYPES.has(event.type) || teamOf(event.team) !== 3 - teamOf(team)
        || !isParticipant(event, "victim", player, role)) continue;
    const second = event.second ?? parseSec(event.time);
    if (second < (deaths[deaths.length - 1]?.respawnSec ?? 0)) continue;
    deaths.push({ deathSec: second, respawnSec: event.respawn_second ?? second + deathTimer(second) });
  }
  return deaths;
}

export const activeDeathAt = (deaths, second) => deaths.find(death => second >= death.deathSec && second < death.respawnSec);

function makeNetwork(points, structureNodes) {
  const edges = new Map();
  for (const path of signposts) {
    path.forEach((node, index) => {
      if (!edges.has(node)) edges.set(node, new Set());
      if (index > 0) edges.get(node).add(path[index - 1]);
      if (index < path.length - 1) edges.get(node).add(path[index + 1]);
    });
  }
  const roads = [...edges.keys()];
  for (const [node, point] of structureNodes) {
    const nearestRoad = roads.reduce((best, road) =>
      distance(point, points[road]) < distance(point, points[best]) ? road : best);
    points[node] = point;
    edges.set(node, new Set([nearestRoad]));
    edges.get(nearestRoad).add(node);
  }
  for (const side of ["blue", "red"]) {
    for (const lane of ["top", "mid", "bot"]) {
      const path = [0, 1, 2, "inhibitor"].map(tier => `${side}-${lane}-${tier}`);
      for (let i = 1; i < path.length; i++) {
        const from = edges.get(path[i - 1]);
        const to = edges.get(path[i]);
        if (from && to) {
          from.add(path[i]);
          to.add(path[i - 1]);
        }
      }
    }
  }

  const paths = new Map();
  function route(start, end) {
    if (start === end) return { hop: null, length: 0 };
    const key = start + "|" + end;
    if (paths.has(key)) return paths.get(key);
    const pending = new Set(edges.keys());
    const costs = new Map([[start, 0]]);
    const parent = new Map();
    while (pending.size) {
      const current = [...pending].reduce((best, node) =>
        (costs.get(node) ?? Infinity) < (costs.get(best) ?? Infinity) ? node : best, null);
      if (!current || current === end) break;
      pending.delete(current);
      for (const neighbor of edges.get(current)) {
        const cost = costs.get(current) + distance(points[current], points[neighbor]);
        if (cost < (costs.get(neighbor) ?? Infinity)) {
          costs.set(neighbor, cost);
          parent.set(neighbor, current);
        }
      }
    }
    let next = end;
    while (parent.has(next) && parent.get(next) !== start) next = parent.get(next);
    paths.set(key, { hop: parent.get(next) === start ? next : null, length: costs.get(end) ?? Infinity });
    return paths.get(key);
  }

  const nearest = location => [...edges.keys()].reduce((best, node) =>
    distance(location, points[node]) < distance(location, points[best]) ? node : best, "blue_mid_center");
  return { route, nearest };
}

function laneOf(role, second) {
  if (role === "TOP" || role === "MID") return role;
  return second < LANE_PHASE_END ? "BOT" : "MID";
}

function laneTarget(role, side, second, goldLead = 0) {
  const lane = laneOf(role, second);
  const ownMid = side === "blue" ? "mid_river_blue" : "mid_river_red";
  if (second < 85) {
    if (lane === "MID") return ownMid;
    return side + (lane === "TOP" ? "_top_mid" : "_bot_mid");
  }
  const phase = (second + (side === "blue" ? 0 : 5) + (role === "SUPPORT" ? 6 : 0)) % 30;
  const pressure = Math.max(-1, Math.min(1, goldLead / 1400));
  const push = phase >= 9 && phase < 18 + 5 * pressure;
  const retreat = phase >= 26 + 3 * pressure;
  if (lane === "MID") return retreat ? ownMid : side + (push ? "_mid_front" : "_mid_farm");
  if (lane === "TOP") return side + (retreat ? "_top_push" : push ? "_top_wave" : "_top_farm");
  return side + (retreat || (role === "SUPPORT" && !push) ? "_bot_mid" : push ? "_bot_wave" : "_bot_farm");
}

function jungleTarget(side, second) {
  const oppositeStart = side === "red";
  const camps = oppositeStart
    ? ["red_redbuff", "red_krugs", "red_raptors", "red_wolves", "red_bluebuff", "red_gromp"]
    : ["blue_redbuff", "blue_krugs", "blue_raptors", "blue_wolves", "blue_bluebuff", "blue_gromp"];
  if (second < FIRST_CAMP) return camps[0];
  const elapsed = second - FIRST_CAMP;
  const stops = [15, 32, 54, 76, 96, 116];
  if (elapsed < stops[5]) return camps[stops.findIndex(end => elapsed < end)];
  if (second < FIRST_SCUTTLER + 18) return oppositeStart ? "scuttle_bot" : "scuttle_top";
  const clear = Math.floor((second - FIRST_SCUTTLER - 18) / 118);
  const phase = (second - FIRST_SCUTTLER - 18) % 118;
  if (phase >= 102) return (clear + Number(oppositeStart)) % 2 ? "scuttle_bot" : "scuttle_top";
  const index = Math.min(5, Math.floor(phase / 17));
  return camps[clear % 2 ? camps.length - 1 - index : index];
}

function objectiveTask(event, role, side, ally, route) {
  const { second, type } = event;
  const lower = type === "drake" || type === "elder";
  const pit = lower ? "drake" : "baron";
  const late = second >= 1050 || type === "baron" || type === "elder";
  const entry = side + "_" + pit + "_entry";
  const cover = side + "_" + pit + "_cover";
  const outerLaner = role === "TOP" || role === "ADC";
  const wrongSide = lower ? role === "TOP" : role === "ADC";
  const staging = outerLaner ? cover : entry;
  const secure = ally && role === "JUNGLE";
  if ((!late && wrongSide) || (!ally && role !== "JUNGLE" && !late)) return null;

  const setup = secure ? 14 : role === "SUPPORT" ? 11 : 7;
  const maxLead = secure ? 63 : late ? 44 : 35;
  let approach = setup;
  for (; approach <= maxLead; approach += 1) {
    const departure = second - approach;
    const origin = role === "JUNGLE" ? jungleTarget(side, departure) : laneTarget(role, side, departure);
    if (route(origin, staging).length <= (approach - setup) * TRAVEL_SPEED) break;
  }
  if (approach > maxLead && !secure) return null;
  return {
    from: second - Math.min(approach, maxLead), to: second + (ally ? 7 : 3),
    node: staging, priority: 1,
    ...(secure ? { engageAt: second - 6, engageNode: pit } : {}),
  };
}

export function simulateMapMovement({ points: landmarks, events, teams, endSec, deathTimer = deathTimerAt }) {
  const points = {
    ...landmarks,
    red_top_base: { x: 80, y: 10 }, red_bot_base: { x: 89, y: 22 },
    blue_top_defence: { x: 11, y: 82 }, blue_bot_defence: { x: 20, y: 89 },
    red_top_defence: { x: 80, y: 11 }, red_bot_defence: { x: 89, y: 19 },
    blue_mid_front: { x: 49, y: 52 }, red_mid_front: { x: 52, y: 49 },
    blue_mid_farm: { x: 46, y: 54 }, red_mid_farm: { x: 54, y: 46 },
    blue_top_farm: { x: 17, y: 24 }, red_top_farm: { x: 27, y: 13 },
    blue_top_wave: { x: 20, y: 18 }, red_top_wave: { x: 24, y: 14 },
    blue_bot_farm: { x: 77, y: 86 }, red_bot_farm: { x: 87, y: 75 },
    blue_bot_wave: { x: 80, y: 82 }, red_bot_wave: { x: 83, y: 78 },
    blue_drake_entry: { x: 62, y: 73 }, red_drake_entry: { x: 74, y: 62 },
    blue_drake_cover: { x: 68, y: 80 }, red_drake_cover: { x: 78, y: 68 },
    blue_baron_entry: { x: 27, y: 38 }, red_baron_entry: { x: 40, y: 28 },
    blue_baron_cover: { x: 23, y: 32 }, red_baron_cover: { x: 35, y: 22 },
  };
  const structureNodes = new Map(events.filter(event => event.structure_id
    && Number.isFinite(event.mapX) && Number.isFinite(event.mapY))
    .map(event => [event.structure_id, { x: event.mapX, y: event.mapY }]));
  const { nearest, route } = makeNetwork(points, structureNodes);
  const length = Math.max(0, Math.ceil(endSec));
  const matches = events.map(event => {
    const exact = event.structure_id || event.location_structure_id;
    const node = structureNodes.has(exact) ? exact : nearest({ x: event.mapX, y: event.mapY });
    return { ...event, second: parseSec(event.time), node };
  }).sort((a, b) => a.second - b.second);
  const finish = matches.findLast(event => event.type === "game_end");
  const attackers = teamOf(finish?.team);
  const breach = finish && matches.findLast(event => event.type === "inhibitor" && teamOf(event.team) === attackers
    && (!finish.lane || finish.lane === event.lane) && event.second < finish.second);
  const firstNexusTower = matches.find(event => event.type === "nexus_tower" && teamOf(event.team) === attackers);
  const siegeStarts = matches.filter(event => event.type === "siege_start" && teamOf(event.team) === attackers);
  const retreats = matches.filter(event => event.type === "siege_retreat" && teamOf(event.team) === attackers);
  const result = {};

  for (const [teamNumber, roster] of teams) {
    const team = teamOf(teamNumber);
    const side = sideOf(team);
    const spawn = "spawn_" + side;
    const opposingRoster = teams.find(([number]) => teamOf(number) === 3 - team)?.[1] || [];
    roster.forEach((player, index) => {
      const role = roleOf(player.position) || ROLES[index];
      const opposingPlayer = opposingRoster.find(candidate => roleOf(candidate.position) === role);
      const tasks = [];
      const deaths = playerDeathWindows(matches, team, player, index, deathTimer);
      if (player.route?.length) {
        result[teamNumber + ":" + index] = recordedMovement(player.route, deaths, endSec);
        return;
      }
      if (finish && attackers === 3 - team) {
        const lane = finish.lane || breach?.lane || "mid";
        const fallBack = firstNexusTower?.second ?? finish.second - 20;
        const rally = Math.min(fallBack - 1, (siegeStarts.at(-1)?.second ?? (breach?.second ?? finish.second - 35) - 30) + index);
        const hold = role === "TOP" ? "top_defence" : role === "ADC" || role === "SUPPORT" ? "bot_defence" : "nexus";
        for (const retreat of retreats) {
          const approach = siegeStarts.findLast(event => event.second < retreat.second);
          if (approach) tasks.push({ from: approach.second, to: retreat.second + 8,
            node: `${side}_${lane}_base`, priority: 1 });
        }
        tasks.push(
          { from: rally, to: fallBack, node: `${side}_${lane}_base`, priority: 1 },
          { from: fallBack + 1, to: finish.second, node: `${side}_${hold}`, priority: 1 },
        );
      }
      for (const event of matches) {
        const second = event.second;
        const actingTeam = teamOf(event.team);
        const ally = actingTeam === team;
        const node = event.node;
        const assigned = event.capture_positions?.includes(role);
        if (ally && assigned && event.type === "siege_retreat") {
          const exit = { top: "top_mid", mid: "mid_t1", bot: "bot_mid" }[event.lane] ?? "mid_t1";
          tasks.push({ from: second, to: second + 40, node: `${side}_${exit}`, priority: 4 });
        } else if (ally && assigned && event.type === "siege_start") {
          const retreat = retreats.find(entry => entry.second >= second);
          tasks.push({ from: second, to: retreat ? retreat.second - 1 : (finish?.second ?? second + 60), node, priority: 1 });
        } else if (ally && assigned && event.structure_id) {
          tasks.push({ from: event.attack_start ?? second - 45, to: second, node, priority: 3 });
        } else if (event.capture_positions && event.structure_id) {
          continue;
        } else if (KILL_TYPES.has(event.type)) {
          const victim = !ally && isParticipant(event, "victim", player, role);
          const involved = ally && (isParticipant(event, "killer", player, role)
            || event.assist_positions?.some(position => roleOf(position) === role));
          if (!victim && !involved) continue;
          const lane = laneTarget(role, side, second);
          const origin = role === "JUNGLE" ? points[jungleTarget(side, second)] : points[lane];
          const lead = Math.min(45, Math.max(12, distance(origin, points[node]) / TRAVEL_SPEED + 8));
          tasks.push({ from: second - lead, to: second + 3, node, priority: 2 });
        } else if (MAJORS.has(event.type)) {
          const approach = objectiveTask(event, role, side, ally, route);
          if (approach) tasks.push(approach);
        } else if (ally && LANE_STRUCTURE_EVENTS.has(event.type)) {
          const description = (event.description || "").toLowerCase();
          const lane = event.lane || (/top|haut/.test(description) ? "top" : /bot|bas/.test(description) ? "bot" : "mid");
          const pusher = lane === "top" ? "TOP" : lane === "bot" ? "ADC" : "MID";
          if (role === pusher || (role === "SUPPORT" && lane === "bot")) {
            tasks.push({ from: second - 23, to: second + 3, node, priority: 0 });
          }
        } else if (ally && (event.type === "nexus_tower" || event.type === "game_end")) {
          const previousStep = matches.findLast(candidate => candidate.second < second && teamOf(candidate.team) === team
            && (candidate.type === "nexus_tower" || (candidate.type === "inhibitor" && candidate.lane === event.lane)));
          const from = Math.max(second - 18, (previousStep?.second ?? 0) + 1);
          tasks.push({ from, to: second, node, priority: 1 });
        }
      }

      const inventory = player.item_timeline || [];
      const timedShopping = inventory.some(entry => Number.isFinite(entry.second));
      const recalls = new Map(inventory.filter(entry => entry.reason === "recall" && Number.isFinite(entry.second))
        .map(entry => [entry.second - 8, entry.second]));
      const purchases = new Set((timedShopping ? [] : inventory)
        .map(entry => Math.round(entry.minute * 60)).filter(second => second >= 150).map(second => second - 8));
      let current = spawn;
      let next = null;
      let position = points[spawn];
      let recallEnd = -1;
      let lastRecall = -Infinity;
      let deathIndex = 0;
      let baseDeparture = -Infinity;
      let returnWaypoints = [];
      const positions = [position];
      const teleports = [];

      const returnFromBase = second => {
        baseDeparture = second + 2;
        returnWaypoints = role === "JUNGLE" ? [jungleTarget(side, baseDeparture)] :
          LANE_APPROACHES[laneOf(role, baseDeparture)].map(node => side + "_" + node);
      };

      for (let second = 1; second <= length; second++) {
        const activeDeath = deaths[deathIndex];
        if (activeDeath && second >= activeDeath.deathSec) {
          if (second < activeDeath.respawnSec) {
            recallEnd = -1;
            positions.push(positions[positions.length - 1]);
            continue;
          }
          deathIndex++;
          teleports.push(second);
          position = points[spawn];
          current = spawn;
          next = null;
          lastRecall = second;
          returnFromBase(second);
          positions.push(position);
          continue;
        }

        const task = tasks.reduce((best, candidate) => {
          if (second < candidate.from || second > candidate.to) return best;
          return !best || candidate.priority > best.priority
            || (candidate.priority === best.priority && candidate.to < best.to) ? candidate : best;
        }, null);
        if (task && !timedShopping) recallEnd = -1;
        if (recalls.has(second)) {
          recallEnd = recalls.get(second);
          lastRecall = second;
        } else if (!task && purchases.has(second) && second - lastRecall >= 115
            && !tasks.some(event => event.from > second && event.from < second + 12)) {
          recallEnd = second + 8;
          lastRecall = second;
        }
        if (second <= recallEnd) {
          if (second === recallEnd) {
            teleports.push(second);
            position = points[spawn];
            current = spawn;
            next = null;
            returnFromBase(second);
          }
          positions.push(position);
          continue;
        }

        const minute = Math.floor(second / 60);
        const economy = player.gold_timeline?.[minute];
        const opposingEconomy = opposingPlayer?.gold_timeline?.[minute];
        const gold = economy?.gold_earned ?? economy?.gold;
        const opposingGold = opposingEconomy?.gold_earned ?? opposingEconomy?.gold;
        const goldLead = Number.isFinite(gold) && Number.isFinite(opposingGold) ? gold - opposingGold : 0;
        if (second < baseDeparture || second < 14 + index * 2) {
          positions.push(position);
          continue;
        }
        if (current === returnWaypoints[0]) returnWaypoints.shift();
        if (task?.priority >= 1) returnWaypoints = [];
        const routeHome = (task?.priority ?? -1) < 1 && returnWaypoints.length > 0;
        const taskTarget = task?.engageAt <= second ? task.engageNode : task?.node;
        const farming = !task && !routeHome && role !== "JUNGLE" && second >= 85;
        const target = (routeHome ? returnWaypoints[0] : taskTarget) ??
          (role === "JUNGLE" ? jungleTarget(side, second) : laneTarget(role, side, second, goldLead));
        let remaining = routeHome && second - baseDeparture < 10 ? RETURN_SPEED :
          farming ? FARM_SPEED : TRAVEL_SPEED;
        while (remaining > 0) {
          next ??= route(current, target).hop;
          if (!next) break;
          const waypoint = points[next];
          const toWaypoint = distance(position, waypoint);
          if (toWaypoint > remaining) {
            position = interpolate(position, waypoint, remaining / toWaypoint);
            break;
          }
          remaining -= toWaypoint;
          position = waypoint;
          current = next;
          next = null;
        }
        const settledInLane = farming && current === target && !next;
        const phase = second * 0.38 + index * 2 + team;
        positions.push(settledInLane ? {
          x: position.x + Math.sin(phase) * 0.65,
          y: position.y + Math.cos(phase) * 0.8,
        } : position);
      }
      result[teamNumber + ":" + index] = { positions, deaths, teleports };
    });
  }
  return result;
}

export function recordedMovement(route, deaths, endSec) {
  const positions = [], teleports = [];
  let i = 0;
  for (let second = 0; second <= endSec; second++) {
    while (route[i + 1]?.[0] <= second) i++;
    const [start, x, y, job] = route[i];
    const next = route[i + 1];
    if (start === second && (job === "base" || job === "respawn")) teleports.push(second);
    const jump = next && (next[3] === "base" || next[3] === "respawn");
    positions.push(!next || jump ? { x, y } :
      interpolate({ x, y }, { x: next[1], y: next[2] }, (second - start) / (next[0] - start)));
  }
  return { positions, deaths, teleports };
}

export function movementPosition(movement, second) {
  const index = Math.min(Math.floor(second), movement.positions.length - 1);
  const from = movement.positions[index];
  const to = movement.positions[index + 1];
  if (!to || movement.teleports.includes(index + 1)) return from;
  return interpolate(from, to, second - index);
}
