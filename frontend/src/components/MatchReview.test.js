import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { checkpoints, explainGap, roleSwings, FightRow } from "./MatchReview";

test("les combats affichent les participants réels du point de vue rouge", () => {
  const fight = { second: 1540, location: "baron", team: 2, gold_gap: 300, replay_cores: [8, 6],
    participants: [["ADC"], ["MID"]], casualties: [1, 0], vision: [0, 1] };
  const node = document.createElement("section");
  node.innerHTML = renderToStaticMarkup(<FightRow fight={fight} blue={false} />);
  const html = node.textContent;
  expect(html).toContain("25:40");
  expect(html).toContain("MID contre ADC");
  expect(html).toContain("-300 or");
  expect(html).toContain("Combat gagné");
});

test("les écarts de revenu par poste ignorent les achats et les relevés incomplets", () => {
  const player = (position, total) => ({position, gold_timeline: [
    {minute: 10, gold_earned: 4000}, {minute: 15, gold_earned: total, gold_available: 0}]});
  const details = {team1_stats: [player("MID", 6800), player("TOP", 6200)],
    team2_stats: [player("TOP", null), player("MID", 6000)]};
  expect(roleSwings(details, 10, 15, true).map(r => r.delta)).toEqual([800]);
  expect(roleSwings(details, 10, 15, false)[0].delta).toBe(-800);
  details.team1_stats[0].gold_reconstructed = true;
  expect(roleSwings(details, 10, 15, true)).toEqual([]);
});

test("les variations d’or se lisent depuis le camp du manager, sans inventer les anciennes données", () => {
  const start = {kills: 400, towers: 0, monsters: 0, farm_pressure: -10};
  const end = {kills: 400, towers: -550, monsters: 75, farm_pressure: 10};
  expect(explainGap(start, end, false).map(row => row.value)).toEqual([550, -75, -20]);
  expect(explainGap(undefined, end, true)).toEqual([]);
});

test("les estimations se limitent aux relevés disponibles et s’inversent selon le camp", () => {
  const gold = [{ minute: 5, g1: 1, g2: 2 }, { minute: 10, g1: 15000, g2: 15000 },
    { minute: 15, g1: 27000, g2: 23000 }, { minute: 20, g1: null, g2: 12 }];
  const blue = checkpoints(gold, true), red = checkpoints(gold, false);
  expect(blue).toHaveLength(2);
  expect(blue[0].chance).toBe(50);
  expect(blue[1].chance).toBeGreaterThan(50);
  expect(blue[1].chance + red[1].chance).toBeCloseTo(100);
});
