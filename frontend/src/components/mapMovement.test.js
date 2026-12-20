import React, { act } from "react";
import { createRoot } from "react-dom/client";
import MiniMap, { MAP_POINTS } from "./MiniMap";
import { movementPosition, simulateMapMovement } from "./mapMovement";

test("la carte masque les ennemis hors vision et respecte le début et la fin des balises", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const previous = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const blue = [{ champion: "Ahri", position: "MID", route: [[0, 8, 87, "base"]], wards: [[80, 68, 61, 170]] }];
  const red = [{ champion: "Azir", position: "MID", route: [[0, 65, 60, "mid"]] }];
  const draw = (second, vision) => {
    act(() => root.render(<MiniMap leftStats={blue} rightStats={red} matchSec={second} vision={vision}
      endSec={240} waves={[[100, 14, 14, 50, 50, 86, 86]]} />));
    return !!container.querySelector("img[alt='Azir']");
  };
  try {
    expect(draw(79, 1)).toBe(false);
    expect(draw(80, 1)).toBe(true);
    expect(draw(170, 1)).toBe(false);
    expect(draw(170, 0)).toBe(true);
    expect(draw(95, 1)).toBe(true);
  } finally {
    act(() => root.unmount());
    global.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

const roster = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"].map(position => ({ position }));

test("les trajets moteur figent la mort et téléportent au retour à la base", () => {
  const route = [[0, 8, 87, "base"], [30, 30, 30, "dead"], [40, 8, 87, "respawn"],
    [80, 60, 60, "recall"], [88, 8, 87, "base"]];
  const trace = run([{ time: "0:30", team: 2, type: "kill", victim_position: "TOP" }],
    [{ ...roster[0], route }, ...roster.slice(1)])["1:0"];
  expect(movementPosition(trace, 39.9)).toEqual({ x: 30, y: 30 });
  expect(movementPosition(trace, 40)).toEqual({ x: 8, y: 87 });
  expect(movementPosition(trace, 87.9)).toEqual({ x: 60, y: 60 });
  expect(movementPosition(trace, 88)).toEqual({ x: 8, y: 87 });
});
const run = (events = [], blue = roster) => simulateMapMovement({
  points: MAP_POINTS, events, teams: [[1, blue], [2, roster]], endSec: 400, deathTimer: () => 10,
});

test("routes each opening to its own lane or jungle camp", () => {
  const movement = run();
  expect(movementPosition(movement["1:0"], 10)).toEqual(MAP_POINTS.spawn_blue);
  expect(movementPosition(movement["1:0"], 62)).toEqual(MAP_POINTS.blue_top_mid);
  expect(movementPosition(movement["1:1"], 55)).toEqual(MAP_POINTS.blue_redbuff);
  expect(movementPosition(movement["1:3"], 62)).toEqual(MAP_POINTS.blue_bot_mid);
  expect(movementPosition(movement["2:1"], 55)).toEqual(MAP_POINTS.red_redbuff);
  expect(movementPosition(movement["1:0"], 33.25)).toEqual(movementPosition(run()["1:0"], 33.25));
  expect(new Set([91, 108, 118].map(second => JSON.stringify(movementPosition(movement["1:0"], second)))).size).toBe(3);
});

test("keeps top farm near the wave and rotates the allied jungler through the dragon approach", () => {
  const baseline = run();
  const top = baseline["1:0"].positions.slice(102, 210);
  expect(top.every(({ x, y }) => x >= 15 && x <= 22 && y >= 16 && y <= 26)).toBe(true);
  expect(new Set(top.map(({ x, y }) => `${x.toFixed(1)}:${y.toFixed(1)}`)).size).toBeGreaterThan(15);

  const movement = run([{ time: "5:00", type: "drake", team: 1 }]);
  expect(movement["1:0"].positions).toEqual(baseline["1:0"].positions);
  expect(movementPosition(movement["1:1"], 293)).not.toEqual(MAP_POINTS.drake);
  expect(movementPosition(movement["1:1"], 300)).toEqual(MAP_POINTS.drake);
  const support = movementPosition(movement["1:4"], 300);
  expect(support).not.toEqual(MAP_POINTS.drake);
  expect(Math.hypot(support.x - MAP_POINTS.drake.x, support.y - MAP_POINTS.drake.y)).toBeLessThan(12);
});

test("holds the victim at the death location until it respawns at base", () => {
  const event = {
    time: "5:00", type: "kill", team: 1, killer_position: "MID", victim_position: "ADC",
    assist_positions: ["SUPPORT"], mapX: MAP_POINTS.baron.x, mapY: MAP_POINTS.baron.y,
  };
  const movement = run([event]);
  const solo = run([{ ...event, assist_positions: [] }]);
  expect(movementPosition(movement["1:2"], 300)).toEqual(MAP_POINTS.baron);
  expect(movementPosition(movement["1:4"], 299)).toEqual(MAP_POINTS.baron);
  expect(movementPosition(solo["1:4"], 299)).not.toEqual(MAP_POINTS.baron);
  expect(movement["1:0"].positions).toEqual(solo["1:0"].positions);
  const victim = movement["2:3"];
  expect(victim.deaths).toEqual([{ deathSec: 300, respawnSec: 310 }]);
  expect(movementPosition(victim, 299)).not.toEqual(MAP_POINTS.spawn_red);
  expect(victim.teleports).toEqual([310]);
  expect(movementPosition(victim, 300)).toEqual(movementPosition(victim, 299));
  expect(movementPosition(victim, 309.5)).toEqual(movementPosition(victim, 299));
  expect(movementPosition(victim, 310)).toEqual(MAP_POINTS.spawn_red);
});

test("holds position during recall and returns to base after the channel", () => {
  const withPurchase = roster.map(player => player.position === "TOP"
    ? { ...player, item_timeline: [{ minute: 3, items: [] }] } : player);
  const top = run([], withPurchase)["1:0"];
  expect(movementPosition(top, 179)).toEqual(movementPosition(top, 172));
  expect(movementPosition(top, 179)).not.toEqual(MAP_POINTS.spawn_blue);
  expect(movementPosition(top, 180)).toEqual(MAP_POINTS.spawn_blue);
  expect(top.teleports).toContain(180);
});

test("puts the assigned attacker at the tower and makes them back away after a repelled siege", () => {
  const tower = { time: "4:00", type: "tower", team: 1, lane: "mid", structure_id: "red-mid-0",
    attack_start: 175, capture_positions: ["MID"], mapX: 61, mapY: 43 };
  const finish = { time: "6:30", type: "game_end", team: 1, lane: "mid", structure_id: "red-nexus",
    attack_start: 340, capture_positions: ["MID"], mapX: 86, mapY: 14 };
  const retreat = { time: "4:10", type: "siege_retreat", team: 1, lane: "mid",
    capture_positions: ["MID"], mapX: 61, mapY: 43 };
  const mid = run([tower, retreat, finish])["1:2"];
  expect(movementPosition(mid, 240)).toEqual({ x: tower.mapX, y: tower.mapY });
  expect(movementPosition(mid, 270).x).toBeLessThan(46);
  expect(movementPosition(mid, 390)).toEqual({ x: finish.mapX, y: finish.mapY });
});

test("rallies living defenders to their own Nexus instead of farming through the siege", () => {
  const events = [
    { type: "inhibitor", time: "5:55", team: 1, lane: "mid" },
    { type: "nexus_tower", time: "6:10", team: 1 },
    { type: "nexus_tower", time: "6:22", team: 1 },
    { type: "game_end", time: "6:30", team: 1, lane: "mid" },
  ];
  const def = run(events);
  const baseline = run();
  const nearNexus = point => Math.hypot(point.x - MAP_POINTS.red_nexus.x, point.y - MAP_POINTS.red_nexus.y);
  expect(nearNexus(movementPosition(def["2:2"], 385))).toBeLessThan(12);
  expect(nearNexus(movementPosition(def["2:4"], 385))).toBeLessThan(12);
  expect(nearNexus(movementPosition(baseline["2:2"], 385))).toBeGreaterThan(30);
});

test("shares the exact shop arrival and does not create a second recall at respawn", () => {
  const withShopping = roster.map(player => player.position === "TOP" ? {
    ...player,
    item_timeline: [
      { minute: 3, second: 197, reason: "recall" },
      { minute: 5, second: 310, reason: "respawn" },
    ],
  } : player);
  const top = run([{ time: "5:00", type: "kill", team: 2, victim_position: "TOP", node: "blue_top_mid" }],
    withShopping)["1:0"];
  expect(movementPosition(top, 196)).not.toEqual(MAP_POINTS.spawn_blue);
  expect(movementPosition(top, 196.5)).toEqual(movementPosition(top, 196));
  expect(movementPosition(top, 197)).toEqual(MAP_POINTS.spawn_blue);
  expect(movementPosition(top, 198)).toEqual(MAP_POINTS.spawn_blue);
  expect(movementPosition(top, 212).x).toBeLessThan(15);
  expect(movementPosition(top, 212).y).toBeLessThan(75);
  expect(movementPosition(top, 230).y).toBeLessThan(40);
  expect(top.teleports).toEqual([197, 310]);
  expect(movementPosition(top, 310)).toEqual(MAP_POINTS.spawn_blue);
});

test("removes every captured tower from the correct side without leaving an event icon", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const previous = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const towers = [
    { type: "first_tower", team: 1, lane: "top", time: "8:00" },
    ...[1, 2, 3].map(minute => ({ type: "tower", team: 1, time: `1${minute}:00` })),
    { type: "tower", team: 2, lane: "bot", time: "13:01" },
  ];
  try {
    act(() => root.render(<MiniMap movementEvents={towers} matchSec={479} endSec={800} />));
    expect(container.querySelectorAll("[data-tower]")).toHaveLength(22);
    act(() => root.render(<MiniMap movementEvents={towers} matchSec={781} endSec={800} />));
    expect(container.querySelectorAll("[data-tower^='red']")).toHaveLength(7);
    expect(container.querySelectorAll("[data-tower^='blue']")).toHaveLength(10);
    expect(container.querySelector("[data-tower='red-top-0']")).toBeNull();
    expect(container.querySelector("[data-tower='blue-bot-0']")).toBeNull();
    expect(container.querySelector("img[alt='tower']")).toBeNull();
    const legacyFinish = [...towers, { type: "game_end", team: 1, time: "13:20" }];
    act(() => root.render(<MiniMap movementEvents={legacyFinish} matchSec={800} endSec={800} />));
    expect(container.querySelector("[data-structure='red-nexus']")).toBeNull();
    expect(container.querySelector("[data-tower^='red-nexus-tower']")).toBeNull();
  } finally {
    act(() => root.unmount());
    global.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("shows the base structures and removes each one at its destruction time", () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const previous = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const events = [
    { type: "inhibitor", time: "8:00", team: 2, structure_id: "blue-bot-inhibitor", respawn_seconds: 300 },
    ...["10:00", "10:20", "10:40"].map((time, index) => ({
      type: "tower", time, team: 1, lane: "mid", structure_id: `red-mid-${index}`,
    })),
    { type: "inhibitor", time: "11:00", team: 1, lane: "mid", structure_id: "red-mid-inhibitor" },
    { type: "nexus_tower", time: "12:45", team: 1, structure_id: "red-nexus-tower-1" },
    { type: "nexus_tower", time: "12:57", team: 1, structure_id: "red-nexus-tower-2" },
    { type: "game_end", time: "13:00", team: 1, structure_id: "red-nexus" },
  ];
  const renderAt = matchSec => act(() => root.render(<MiniMap movementEvents={events} matchSec={matchSec} endSec={780} />));
  const standing = key => container.querySelector(`[data-structure="${key}"]`);
  try {
    renderAt(659);
    expect(standing("red-mid-2")).toBeNull();
    expect(standing("red-mid-inhibitor")).not.toBeNull();
    renderAt(766);
    expect(standing("red-mid-inhibitor")).toBeNull();
    expect(standing("blue-bot-inhibitor")).toBeNull();
    expect(standing("red-nexus-tower-1")).toBeNull();
    expect(standing("red-nexus-tower-2")).not.toBeNull();
    expect(standing("red-nexus")).not.toBeNull();
    renderAt(780);
    expect(standing("red-nexus")).toBeNull();
    expect(standing("red-nexus-tower-2")).toBeNull();
    expect(standing("blue-bot-inhibitor")).not.toBeNull();
    expect(standing("red-top-0")).not.toBeNull();
  } finally {
    act(() => root.unmount());
    global.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
