import React from "react";

const labels = { kills: "Éliminations", assists: "Assistances", cs: "Farm", vision_score: "Vision" };

export default function CareerArchive({ archive }) {
  const { records, champions, moves, rival } = archive;
  if (!champions.length && !moves.length && !Object.keys(records).length && !archive.retirements?.length) return null;
  return <section className="card" style={{ padding: 18, marginBottom: 18 }}>
    <h3>Archives des splits terminés</h3>
    {archive.retirements?.length > 0 && <details><summary>Fins de carrière simulées</summary>
      {archive.retirements.map(r => <p key={r.id}>{r.season} · {r.name} · {r.club} · {r.age} ans</p>)}
    </details>}
    {archive.awards?.length > 0 && <details><summary>Joueurs du split · meilleure note moyenne sur au moins cinq manches nationales</summary>
      {archive.awards.map((a,i) => <p key={i}>{a.split} · {a.player} · {a.average}/10 sur {a.games} manches</p>)}
    </details>}
    {archive.international_awards?.map((a,i) => <p key={i}>{a.split} · MVP {a.event} · {a.player} · {a.average}/10 en {a.games} manches</p>)}
    {Object.entries(archive.international || {}).map(([event, r]) => <p key={event}>
      Record d’éliminations · {event.toUpperCase()} · {r.name} sur {r.champion} · {r.kills} · {r.split}</p>)}
    {archive.careers?.length > 0 && <details><summary>Parcours des joueurs · {archive.careers.length}</summary>
      <div style={{maxHeight: 300, overflow: "auto"}}>
        {archive.careers.map((p,i) => <details key={i}>
          <summary>{p.name} · {p.teams.join(" → ")} · {p.wins} victoires en {p.games} manches · {p.titles || 0} titre(s)</summary>
          {Object.entries(p.splits || {}).map(([split, row]) => <p key={split}>{split} · {row.wins} V · {row.games-row.wins} D</p>)}
        </details>)}
      </div>
    </details>}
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
