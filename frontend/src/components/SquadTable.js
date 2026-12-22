import React, { useContext } from "react";
import { PlayerImagesContext, formatMoney } from "../shared";

export function Identity({player}) {
  const images = useContext(PlayerImagesContext);
  const src = images?.[player.name.toLowerCase()];
  return <span className="v-identity">
    <span className="v-face">{src ? <img alt="" src={src} loading="lazy"/> : player.name.slice(0,2).toUpperCase()}</span>
    {player.name}
  </span>;
}

export default function SquadTable({players, onSelect, selected, contracts, onSwap}) {
  const positions = ["TOP","JUNGLE","MID","ADC","SUPPORT"];
  return <div className="v-scroll"><table className="v-table">
    <thead><tr><th>Poste</th><th>Joueur</th><th>Note</th>
      {contracts ? <><th>Salaire annuel</th><th>Statut</th></> : <><th>Moral</th><th>Fatigue</th></>}
      <th>Signature</th>{onSwap && <th>Composition</th>}</tr></thead>
    <tbody>{[...players].sort((a,b) => positions.indexOf(a.position)-positions.indexOf(b.position)).map(p =>
      <tr key={p.id} aria-selected={selected?.id === p.id} onClick={() => onSelect(p)} style={{cursor:"pointer"}}>
        <td><span className={"pos-badge pos-"+p.position}>{p.position}</span></td>
        <td><button onClick={e => {e.stopPropagation(); onSelect(p);}}><Identity player={p}/></button></td>
        <td><b style={{color:"var(--accent)"}}>{p.rating}</b></td>
        {contracts ? <><td>{p.salary == null ? "—" : formatMoney(p.salary)}</td><td>{p.is_starter ? "Titulaire" : "Réserve"}</td></> :
          ["moral","fatigue"].map(key => <td key={key}>{p[key] == null ? "—" : <>
            <meter min="0" max="100" value={p[key]} low="35" high="70" optimum={key==="moral"?100:0}/> {Math.round(p[key])}%</>}</td>)}
        <td>{p.champion_signature || "—"}</td>
        {onSwap && <td><button className="v-link" onClick={e => {e.stopPropagation();onSwap(p);}}>{p.is_starter?"Titulaire":"Réserve"} ⇄</button></td>}
      </tr>)}</tbody>
  </table></div>;
}
