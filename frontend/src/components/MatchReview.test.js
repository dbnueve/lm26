import { checkpoints, explainGap } from "./MatchReview";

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
