import React from "react";
import "./MatchBroadcast.css";

const SLOT_COUNT = 6;

export const purchaseSecond = entry => entry.second ?? entry.minute * 60;

export default function MatchItemSlots({ player, matchSec = Infinity }) {
  if (!player.item_patch || !Array.isArray(player.item_timeline)) return null;

  const items = player.item_timeline.findLast(entry => purchaseSecond(entry) <= matchSec)?.items ?? [];
  return (
    <span className="match-item-slots" role="group" aria-label="Objets simulés">
      {Array.from({ length: SLOT_COUNT }, (_, index) => {
        const item = items[index];
        return item ? (
          <span key={index} className="match-item-slot" role="img" aria-label={item.name} title={item.name}>
            <span aria-hidden="true">{item.name.slice(0, 1)}</span>
            <img
              src={`https://ddragon.leagueoflegends.com/cdn/${player.item_patch}/img/item/${item.icon}`}
              alt=""
              onError={(event) => { event.currentTarget.hidden = true; }}
            />
          </span>
        ) : <span key={index} className="match-item-slot" aria-hidden="true" />;
      })}
    </span>
  );
}
