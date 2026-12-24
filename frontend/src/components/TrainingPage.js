import React, { useEffect, useState } from "react";
import { Calendar, Check, Clock, Eye, Moon, Sword, Target } from "@phosphor-icons/react";
import { API_CLIENT, formatMoney } from "../shared";
import { _ddVersion, toDDragonKey } from "./ddHelpers";
import "./TrainingPage.css";

const ROLES = [["TOP", "Top"], ["JUNGLE", "Jungle"], ["MID", "Mid"], ["ADC", "ADC"], ["SUPPORT", "Support"]];
const SLOTS = ["Début de semaine", "Milieu de semaine", "Fin de semaine"];
const ACTIVITIES = {
  off: { name: "Créneau libre", Icon: Clock },
  scrims: { name: "Scrim", Icon: Sword },
  vod_review: { name: "Analyse vidéo", Icon: Eye },
  bootcamp: { name: "Bootcamp", Icon: Target },
  rest: { name: "Repos", Icon: Moon },
};
const FALLBACK = { budget: "Budget insuffisant", opponent: "Aucun adversaire disponible", lineup: "Séance déjà couverte ou effectif indisponible" };
const signed = value => value > 0 ? "+" + value : String(value);

function SessionCard({ index, session, program, lineupCount, locked, onChange }) {
  const { Icon } = ACTIVITIES[session.activity];
  const activity = program.activities[session.activity];
  const cost = Math.floor((activity?.cost || 0) * lineupCount / 5);

  function changePick(role, champion) {
    const picks = { ...session.picks };
    if (champion) picks[role] = champion;
    else delete picks[role];
    onChange({ ...session, picks });
  }

  return (
    <article className="card training-session">
      <div className="training-session-title">
        <Icon size={20} aria-hidden="true" />
        <h2>{SLOTS[index]}</h2>
      </div>
      <label className="training-field">
        Activité
        <select aria-label={`Activité · ${SLOTS[index]}`} value={session.activity} disabled={locked}
          onChange={event => {
            const next = event.target.value;
            onChange({
              ...session, activity: next,
              fearless: next === "scrims" && Boolean(session.fearless),
              opponent_name: next === "scrims" ? session.opponent_name : null,
              picks: next === "scrims" ? session.picks : {},
            });
          }}>
          {Object.entries(ACTIVITIES).map(([id, entry]) => <option value={id} key={id}>{entry.name}</option>)}
        </select>
      </label>
      {activity && (
        <div className="training-effects">
          <span>Fatigue <strong>{signed(activity.fatigue)}</strong></span>
          <span>Moral <strong>{signed(activity.moral)}</strong></span>
          <span>{formatMoney(cost)} €</span>
        </div>
      )}
      {session.activity === "scrims" && (
        <>
          <label><input type="checkbox" checked={!!session.fearless} disabled={locked}
            onChange={event => onChange({ ...session, fearless: event.target.checked })} />
            BO5 Fearless · choix manuels en première manche</label>
          <p className="training-opponent">
            Adversaire <strong>{session.opponent_name || "Attribué automatiquement"}</strong>
          </p>
          <label className="training-field">
            Axe de travail
            <select aria-label={`Axe de travail · ${SLOTS[index]}`} value={session.focus_lane} disabled={locked}
              onChange={event => onChange({ ...session, focus_lane: event.target.value })}>
              <option value="top">Top</option><option value="mid">Mid</option><option value="bot">Bot</option>
            </select>
          </label>
          <div className="training-picks">
            <h3>Champions à travailler</h3>
            {ROLES.map(([role, label]) => {
              const chosen = session.picks?.[role] || "";
              return (
                <label key={role} className="training-pick">
                  {chosen && (
                    <img alt="" width="24" height="24" loading="lazy"
                      src={`https://ddragon.leagueoflegends.com/cdn/${_ddVersion}/img/champion/${toDDragonKey(chosen)}.png`}
                      onError={event => { event.currentTarget.hidden = true; }} />
                  )}
                  <span>{label}</span>
                  <select aria-label={`Champion ${label} · ${SLOTS[index]}`} value={chosen} disabled={locked}
                    onChange={event => changePick(role, event.target.value)}>
                    <option value="">Pick automatique</option>
                    {chosen && !program.champions.includes(chosen) && <option value={chosen}>{chosen} · indisponible</option>}
                    {program.champions.map(champion => (
                      <option key={champion} value={champion}
                        disabled={Object.entries(session.picks || {}).some(([otherRole, pick]) => otherRole !== role && pick === champion)}>
                        {champion}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>
        </>
      )}
    </article>
  );
}

function SessionReport({ report }) {
  return (
    <details className="card training-report">
      <summary>
        <span>{ACTIVITIES[report.activity]?.name} · {SLOTS[report.slot]}</span>
        <strong>{report.status === "completed" ? (report.opponent_name || "Terminée") : FALLBACK[report.reason]}</strong>
      </summary>
      {report.status === "completed" && (
        <div className="training-report-body">
          {report.opponent_name && (
            <>
              {report.series && <><strong>BO5 Fearless · {report.series_score.join("–")}</strong>
                {report.series.map((g, i) => <p key={i}>Manche {i+1} · {g.won ? "V" : "D"} · {g.lineup.map(p => p.champion).join(", ")}</p>)}
                <strong>Détail de la première manche</strong></>}
              <p>{report.won ? "Victoire" : "Défaite"} · {report.duration} min · Éliminations {report.kills.join("–")} · Δ or à 15 min {report.gold_diff_15 == null ? "—" : signed(report.gold_diff_15)}</p>
              <p>Ganks réussis · Top {report.ganks.top} / Mid {report.ganks.mid} / Bot {report.ganks.bot}
                {report.first_drake != null && ` · Premier dragon ${report.first_drake ? "sécurisé" : "perdu"}`}</p>
              <ul className="training-report-lineup">
                {report.lineup.map(player => (
                  <li key={player.position}>
                    <span>{player.position} · {player.player_name}</span>
                    <strong>{player.champion || "—"}{player.focus && <Check size={14} aria-label="Champion travaillé" />}</strong>
                    <span>{player.kills}/{player.deaths}/{player.assists}</span>
                  </li>
                ))}
              </ul>
              {report.duo_focus && <p>Coordination travaillée · {report.duo_focus}</p>}
              {report.review && <aside>
                <strong>Bilan des scrims · {report.review.games} manche(s)</strong>
                {report.review.mean_gap != null && <p>Écart moyen à 15 min · {signed(report.review.mean_gap)} or</p>}
                {report.review.ahead > 0 && <p>Avances converties en victoire · {report.review.ahead - report.review.lost_leads}/{report.review.ahead}</p>}
                <p>{report.review.advice}</p>
              </aside>}
            </>
          )}
          <p>Dépense {formatMoney(report.cost)} €</p>
        </div>
      )}
      {report.status === "rest" && <p className="training-report-body">Séance remplacée par du repos.</p>}
    </details>
  );
}

export default function TrainingPage({ userTeam }) {
  const [week, setWeek] = useState(null);
  const [program, setProgram] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [repeat, setRepeat] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const lineupCount = new Set((userTeam.players || []).map(player => player.position)).size;

  useEffect(() => {
    let active = true;
    setError("");
    setNotice("");
    API_CLIENT.get("/training/program", { params: week == null ? {} : { week } })
      .then(({ data }) => {
        if (!active) return;
        setProgram(data);
        setSessions(data.sessions);
        setRepeat(data.repeat);
      })
      .catch(error => {
        if (active) setError(error.response?.data?.detail || "Impossible de charger le programme.");
      });
    return () => { active = false; };
  }, [week, userTeam.id]);

  async function saveProgram(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const { data } = await API_CLIENT.put("/training/program", {
        season: program.season, split: program.split, week: program.week,
        repeat: program.week === program.current_week && repeat,
        sessions: sessions.map(({ activity, focus_lane, picks, fearless }) => ({ activity, focus_lane, picks, fearless })),
      });
      setProgram(data);
      setSessions(data.sessions);
      setRepeat(data.repeat);
      setNotice("Programme enregistré.");
    } catch (error) {
      const detail = error.response?.data?.detail;
      setError(typeof detail === "string" ? detail : "Impossible d’enregistrer le programme.");
    } finally {
      setSaving(false);
    }
  }

  if (!program) return <p role={error ? "alert" : "status"}>{error || "Chargement de l’entraînement…"}</p>;

  const total = field => sessions.reduce((sum,s) => sum + (program.activities[s.activity]?.[field] ?? 0),0);
  const dirty = sessions !== program.sessions || repeat !== program.repeat;
  const loadingWeek = week != null && week !== program.week;
  const cost = sessions.reduce((sum, session) => sum + Math.floor((program.activities[session.activity]?.cost || 0) * lineupCount / 5), 0);
  return (
    <section className="training-page animate-slide-up">
      <header className="training-heading">
        <div><h1 className="font-heading">Programme d’entraînement</h1>
          <p>Saison {program.season} · Split {program.split} · Patch {program.patch}</p></div>
        <label className="training-week">
          <Calendar size={20} aria-hidden="true" />
          <span>Semaine</span>
          <select value={week ?? program.week} disabled={saving}
            onChange={event => setWeek(Number(event.target.value))}>
            {Array.from({ length: program.weeks }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
          </select>
        </label>
      </header>

      <section className="v-panel" aria-label="Bilan prévisionnel">
        <div className="v-head">
          <h3>{sessions.filter(s => s.activity==="scrims").length} scrim(s)</h3>
          <span>Fatigue <b>{signed(total("fatigue"))}</b></span>
          <span>Moral <b>{signed(total("moral"))}</b></span>
          <span>Coût <b>{formatMoney(cost)} €</b></span>
          <span className="chip chip-accent" role="status">{program.locked ? "Verrouillé" : dirty ? "Modifications à enregistrer" : program.configured ? "Enregistré" : "Suggestion"}</span>
        </div>
        <p className="v-sub v-row">Cumul théorique avant les limites individuelles et les éventuels remplacements de séances.</p>
      </section>
      <p className="training-explainer">
        Les séances s’enchaînent avant le premier match officiel de l’équipe. Les champions choisis en scrim gagnent un bonus de draft au poste travaillé, plafonné à +1 après quatre séances.
      </p>
      {program.locked && <p className="training-status">Semaine verrouillée. Tu peux consulter les séances et leurs résultats.</p>}
      {!program.configured && !program.locked && <p className="training-status">Proposition de programme. Enregistre-la pour activer les séances.</p>}
      {error && <p className="training-status training-error" role="alert">{error}</p>}

      <form onSubmit={saveProgram} aria-busy={loadingWeek || saving}>
        <div className="training-grid">
          {sessions.map((session, index) => (
            <SessionCard key={index} index={index} session={session} program={program} lineupCount={lineupCount}
              locked={program.locked || loadingWeek || saving}
              onChange={next => {
                setNotice("");
                setSessions(current => current.map((slot, i) => i === index ? next : slot));
              }} />
          ))}
        </div>
        {!program.locked && <div className="card training-save">
          <div><strong>Budget prévu · {formatMoney(cost)} €</strong><p>Une séance trop chère est remplacée par du repos.</p></div>
          {program.week === program.current_week && (
            <label><input type="checkbox" checked={repeat} disabled={saving || loadingWeek}
              onChange={event => { setRepeat(event.target.checked); setNotice(""); }} /> Reconduire les semaines suivantes</label>
          )}
          <button type="submit" className="btn-primary" disabled={saving || loadingWeek}>Enregistrer le programme</button>
        </div>}
      </form>
      {notice && <p role="status" className="training-status">{notice}</p>}
      {program.reports.length > 0 && (
        <section className="training-reports" aria-label="Bilan de la semaine">
          <h2 className="font-heading">Bilan de la semaine</h2>
          {program.reports.map(report => <SessionReport key={report.slot} report={report} />)}
        </section>
      )}
    </section>
  );
}
