import React from "react";

const labels = { kills: "Éliminations", assists: "Assistances", cs: "Farm", vision_score: "Vision" };

export default function CareerArchive({ archive }) {
  const { records, champions, moves, rival } = archive;
  if (!champions.length && !moves.length && !Object.keys(records).length) return null;
  return <section className="card" style={{ padding: 18, marginBottom: 18 }}>
    <h3>Archives des splits terminés</h3>
    {rival && <p>Rivalité · {rival.team} · {rival.wins || 0} V / {rival.losses || 0} D</p>}
    <div style={{ display: "flex", flexWrap: "wrap", gap: 18, marginBlock: 14 }}>
      {Object.entries(records).map(([field, record]) => <div key={field} style={{ flex: "1 0 145px" }}>
        <strong>{labels[field]} · {record.value}</strong>
        <div>{record.name} · {record.champion}</div>
        <small>{record.split} · vs {record.opponent}</small>
      </div>)}
    </div>
    {champions.length > 0 && <details><summary>Hall of Fame · participations aux splits remportés par un club</summary>
      {champions.map(p => <p key={p.id}>{p.name} · {p.titles}</p>)}
    </details>}
    {moves.length > 0 && <details><summary>Historique des transferts · {moves.length}</summary>
      <div style={{ maxHeight: 300, overflow: "auto" }}>
        {moves.map((m, i) => <p key={i}>{m.split} · {m.player} ({m.position}) · {m.seller} → {m.destination}
          {" · "}{m.amount.toLocaleString("fr-FR")} €</p>)}
      </div>
    </details>}
  </section>;
}
