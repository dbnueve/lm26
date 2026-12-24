import React, {act} from "react";
import {createRoot} from "react-dom/client";
import SquadTable from "./SquadTable";
import SchedulePage from "./SchedulePage";

jest.mock("./TeamLogo", () => () => null);

let host, root;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

test("l’effectif trie les postes sans modifier la liste ni inventer de salaire", () => {
  const players = [{id:"b",name:"B",position:"MID"},{id:"a",name:"A",position:"TOP"}];
  const select = jest.fn();
  act(() => root.render(<SquadTable players={players} onSelect={select} contracts/>));
  const row = host.querySelector("tbody tr");
  expect(row.cells).toHaveLength(host.querySelectorAll("th").length);
  expect(row.cells[1].textContent).toBe("TOP");
  expect(row.cells[3].textContent).toBe("—");
  act(() => row.querySelector("button").click());
  expect(select).toHaveBeenCalledTimes(1);
  expect(select).toHaveBeenCalledWith(players[1]);
  expect(players[0].id).toBe("b");
});

test("une seule semaine en cours et aucune rencontre future lancée par erreur", () => {
  const schedule = [1,2,3].map(week => ({week,id:week,team1:"a",team2:"b",played:week===1}));
  const play = jest.fn();
  act(() => root.render(<SchedulePage userTeam={{id:"a"}} teams={[]} schedule={schedule} onPlay={play}/>));
  expect(host.textContent.match(/En cours/g)).toHaveLength(1);
  expect(host.textContent).toContain("À venir");
  act(() => [...host.querySelectorAll("button")].find(b => b.textContent.includes("Jouer")).click());
  expect(play).toHaveBeenCalledWith(schedule[1]);
});
