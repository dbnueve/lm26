import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AttributeComparison } from "./PlayerAttributes";

test("comparison uses only shared measurements and handles missing starters", () => {
  const player = {name: "A", attribute_profile: { attributes: {
    farm: {value: 80}, lane: {value: 75}, vision: {value: 70}, combat: {value: 90},
  }}};
  const starter = {name: "B", attribute_profile: { attributes: {
    farm: {value: 70}, lane: {value: 75}, vision: {value: 73},
  }}};
  expect(renderToStaticMarkup(<AttributeComparison player={player} />)).toBe("");
  const html = renderToStaticMarkup(<AttributeComparison player={player} starter={starter} />);
  const container = document.createElement("div");
  container.innerHTML = html;
  expect(container.textContent).toContain("(+10)");
  expect(container.textContent).toContain("(-3)");
  expect(html).not.toContain("Combat");
  expect(html).not.toContain("NaN");
});
