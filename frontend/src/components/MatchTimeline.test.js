import React, { act } from "react";
import { createRoot } from "react-dom/client";
import MatchTimeline from "./MatchTimeline";

jest.mock("./TeamLogo", () => () => null);
jest.mock("./MiniMap", () => ({
  __esModule: true,
  default: () => null,
  EVENT_ICON_URLS: {},
  EventIcon: () => null,
  getDrakeKind: index => ["infernal", "cloud"][index],
  ObjectiveTracker: () => <span>Objectifs neutres</span>,
}));

test("keeps blue and red in broadcast order and reveals the match as it plays", () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const onContinue = jest.fn();
  const findButton = label => [...container.querySelectorAll("button")]
    .find(button => button.textContent.includes(label));
  const click = label => act(() => findButton(label).click());
  const advance = ms => act(() => jest.advanceTimersByTime(ms));
  const previousActEnvironment = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();

  try {
    act(() => root.render(
      <MatchTimeline
        team1Abbr="BLEU"
        team2Abbr="ROUGE"
        userIsTeam1={false}
        team1Stats={[{
          position: "TOP", player_name: "Test", kills: 1, deaths: 0, assists: 2, cs: 22,
          gold_timeline: [{ minute: 0, gold_earned: 500, gold_available: 50 },
            { minute: 1, gold_earned: 875, gold_available: 75 }],
          item_patch: "16.7.1",
          item_timeline: [
            { minute: 0, items: [{ name: "Doran's Blade", icon: "1055.png" }] },
            { minute: 0, second: 59, reason: "recall", gold_available: 0,
              items: [{ name: "Long Sword", icon: "1036.png" }] },
            { minute: 2, items: [{ name: "Caulfield's Warhammer", icon: "3133.png" }] },
          ],
        }, { position: "JUNGLE", player_name: "Ancienne valeur bleue", gold: 8532 }]}
        team2Stats={[
          { position: "TOP", champion: "Gnar", player_name: "Adversaire TOP", kills: 0, deaths: 1, assists: 0,
            gold_timeline: [{ minute: 0, gold: 500 }, { minute: 1, gold: 750 }] },
          { position: "JUNGLE", player_name: "Ancienne sauvegarde", kills: 0, deaths: 0, assists: 0, gold: 15578 },
        ]}
        goldTimeline={[{ minute: 0, g1: 2500, g2: 2500 }, { minute: 1, g1: 5500, g2: 4500 }]}
        events={[
          { time: "0:20", type: "drake", team: 1 },
          { time: "0:51", type: "drake", team: 2 },
          { time: "0:58", type: "first_blood", team: 1, killer_position: "MID", victim_position: "TOP", assist_positions: ["TOP"] },
          { time: "1:15", type: "kill", team: 1, killer_position: "TOP", victim_position: "MID", assist_positions: [] },
          { time: "1:45", type: "kill", team: 1, killer_position: "MID", victim_position: "JUNGLE", assist_positions: ["TOP"] },
          { time: "2:00", type: "game_end", team: 1 },
        ]}
        onContinue={onContinue}
      />
    ));

    expect(container.querySelector(".broadcast-side-blue").textContent).toContain("BLEU");
    expect(container.querySelector(".broadcast-side-red").textContent).toContain("ROUGE");
    expect(container.querySelector(".broadcast-hud .broadcast-objectives").textContent).toContain("Objectifs neutres");
    const stage = container.querySelector(".broadcast-stage");
    expect(stage.querySelector(".broadcast-hud")).not.toBeNull();
    expect(stage.querySelector(".broadcast-roster-blue + .broadcast-map-cell + .broadcast-roster-red")).not.toBeNull();
    expect(stage.querySelector(".broadcast-economy h3").textContent).toContain("Écart d’or");
    expect(stage.querySelector(".broadcast-events h3").textContent).toBe("Temps forts");
    expect(stage.querySelector(".broadcast-transport [aria-pressed='true']").textContent).toBe("1×");
    const blueKda = () => stage.querySelector(".broadcast-roster-blue .broadcast-player-row .broadcast-player-kda").textContent;
    const redKda = () => stage.querySelector(".broadcast-roster-red .broadcast-player-row .broadcast-player-kda").textContent;
    const blueFarm = () => stage.querySelector(".broadcast-roster-blue .broadcast-player-row .broadcast-player-cs").textContent;
    expect(container.textContent).toContain("K/D/A");
    expect(blueKda()).toBe("0/0/0");
    expect(blueFarm()).toBe("0");
    expect(stage.querySelector(".broadcast-roster-blue .broadcast-player-row .broadcast-player-gold").textContent).toBe("0");
    expect(container.textContent).toContain("Ancienne sauvegarde");
    expect(container.querySelectorAll(".match-item-slots")).toHaveLength(1);
    expect(container.querySelector("[aria-label=\"Doran's Blade\"]")).not.toBeNull();
    expect(container.querySelector("[aria-label='Long Sword']")).toBeNull();
    expect(container.querySelectorAll(".broadcast-chart-slot")).toHaveLength(1);

    click("Pause");
    advance(3000);
    expect(container.querySelector("input[type=range]").value).toBe("0");

    click("Reprendre");
    advance(3000);
    expect(container.querySelector(".broadcast-lead").textContent.trim()).toBe("BLEU +1.0k");
    expect(blueKda()).toBe("0/0/1");
    expect(redKda()).toBe("0/1/0");
    expect(stage.querySelector(".broadcast-roster-red .broadcast-player-portrait[data-dead='true'] .broadcast-player-respawn").textContent).toBe("8");
    expect(stage.querySelector(".broadcast-objectives .broadcast-objective-captures-blue [aria-label='Dragon infernal']")).not.toBeNull();
    expect(stage.querySelector(".broadcast-objectives .broadcast-objective-captures-red [aria-label='Dragon des nuages']")).not.toBeNull();
    expect(stage.querySelector(".broadcast-scoreline .broadcast-drake-icon")).toBeNull();
    expect(stage.querySelector(".broadcast-gold svg")).not.toBeNull();
    expect(stage.querySelector(".broadcast-roster-blue .broadcast-player-row .broadcast-player-gold").textContent).toBe("+125");
    expect(stage.querySelector(".broadcast-roster-blue .broadcast-player-row .broadcast-player-gold").title)
      .toContain("75 PO disponibles");
    expect(stage.querySelector(".broadcast-roster-red .broadcast-player-row .broadcast-player-gold").textContent).toBe("-125");
    expect(container.querySelector("[aria-label='Long Sword'] img").getAttribute("src"))
      .toContain("/16.7.1/img/item/1036.png");
    expect(container.querySelectorAll(".broadcast-chart-slot")).toHaveLength(2);

    click("Aller à la fin");
    expect(container.querySelector("input[type=range]").value).toBe("120");
    expect(blueFarm()).toBe("22");
    expect(stage.querySelector(".broadcast-transport .broadcast-result")).not.toBeNull();
    expect(container.querySelector("[aria-label='Long Sword']")).toBeNull();
    expect(container.querySelector("[aria-label=\"Caulfield's Warhammer\"]")).not.toBeNull();
    expect(blueKda()).toBe("1/0/2");
    expect(stage.querySelector(".broadcast-player-respawn")).toBeNull();
    expect(container.textContent).not.toContain("7046");
    act(() => stage.querySelector(".broadcast-chart-slot[title^='1 min']").click());
    expect(container.querySelector("input[type=range]").value).toBe("60");
    expect(blueFarm()).toBe("0");
    expect(blueKda()).toBe("0/0/1");
    click("Aller à la fin");
    click("Voir le résultat final");
    expect(onContinue).toHaveBeenCalledTimes(1);
  } finally {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
    global.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});
