import { ownMatch, needsGameRefresh } from "./mpEvents";

test("both managers can resume their draft, a third manager cannot", () => {
  const match = { id: "m", team1: "blue", team2: "red", played: false };
  for (const team of ["blue", "red"]) expect(ownMatch([match], "m", team)).toBe(match);
  for (const team of [null, "other"]) expect(ownMatch([match], "m", team)).toBeNull();
  expect(ownMatch([{ ...match, played: true }], "m", "red")).toBeNull();
});

test("a pick or vote does not refetch the full schedule", () => {
  expect(needsGameRefresh("mp_draft_update")).toBe(false);
  expect(needsGameRefresh("ready_changed")).toBe(false);
  expect(needsGameRefresh("state_changed")).toBe(true);
  expect(needsGameRefresh("hello")).toBe(true);
});
