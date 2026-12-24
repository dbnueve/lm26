import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Envelope, EnvelopeOpen, CheckCircle, ArrowLeft } from "@phosphor-icons/react";
import { API_CLIENT } from "../shared";
import "./InboxPage.css";

const TYPE_INTL  = "international";

const SENDER_AVATARS = {
  "Direction Sportive":      "DS",
  "Manager Général":         "MG",
  "Président":               "PR",
  "Directeur Sportif":       "DS",
  "Scout International":     "SI",
  "Cellule de Recrutement":  "CR",
  "Analyste Tactique":       "AT",
  "Sponsor Principal":       "SP",
  "Manager Financier":       "MF",
  "@LoLAnalyst_EU":          "LA",
  "LeagueFanatic42":         "LF",
  "EsportsInsider":          "EI",
  "@CriticalCoach":          "CC",
  "LoLFan_Frustrated":       "LF",
  "EsportsBetting":          "EB",
  "@ProScoutWatch":          "PS",
};

const SENDER_COLORS = {
  "Direction Sportive":      "#3b82f6",
  "Manager Général":         "#8b5cf6",
  "Président":               "#f59e0b",
  "Directeur Sportif":       "#3b82f6",
  "Scout International":     "#10b981",
  "Cellule de Recrutement":  "#06d6a0",
  "Analyste Tactique":       "#60a5fa",
  "Sponsor Principal":       "#fbbf24",
  "Manager Financier":       "#fb923c",
  "@LoLAnalyst_EU":          "#06b6d4",
  "LeagueFanatic42":         "#22c55e",
  "EsportsInsider":          "#64748b",
  "@CriticalCoach":          "#ef4444",
  "LoLFan_Frustrated":       "#f97316",
  "EsportsBetting":          "#6366f1",
  "@ProScoutWatch":          "#2dd4bf",
};

const getAvatar = (sender) => SENDER_AVATARS[sender] || sender.substring(0, 2).toUpperCase();
const getColor  = (sender) => SENDER_COLORS[sender]  || "var(--accent)";

const MessageRow = ({ msg, selected, onClick, disabled }) => {
  const color = getColor(msg.sender);
  return (
    <button type="button" className="inbox-row" aria-pressed={selected} disabled={disabled}
      onClick={onClick}
      style={{
        display: "flex", alignItems: "flex-start", gap: 12,
        padding: "12px 14px", cursor: "pointer",
        background: selected ? "var(--accent-dim)" : "transparent",
        borderLeft: selected ? "2px solid var(--accent)" : "2px solid transparent",
        borderBottom: "1px solid var(--border)",
        transition: "background var(--t-fast)",
      }}
    >
      {/* Avatar */}
      <div style={{
        width: 36, height: 36, borderRadius: "50%", flexShrink: 0,
        background: color + "22", border: `1px solid ${color}44`,
        display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: 11, fontWeight: 800, color,
      }}>
        {getAvatar(msg.sender)}
      </div>

      {/* Content */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 2 }}>
          <span style={{ fontSize: 13, fontWeight: msg.read ? 500 : 700, color: msg.read ? "var(--text-2)" : "var(--text-1)" }}>
            {msg.sender}
          </span>
          <span style={{ fontSize: 10, color: "var(--text-2)", flexShrink: 0, marginLeft: 8 }}>
            {categories[categoryOf(msg)]}
          </span>
        </div>
        <div style={{ fontSize: 13, fontWeight: msg.read ? 400 : 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: msg.read ? "var(--text-2)" : "var(--text-1)" }}>
          {msg.subject}
        </div>
        <div style={{ fontSize: 11, color: "var(--text-2)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 2 }}>
          {msg.body.substring(0, 80)}…
        </div>
      </div>

      {/* Unread dot */}
      {!msg.read && (
        <div style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--accent)", flexShrink: 0, marginTop: 6 }} />
      )}
    </button>
  );
};

// ── International standings renderer ─────────────────────────────────────────
const MEDAL_COLORS = ["#FFD700", "#C0C0C0", "#CD7F32", null, null];

const NARRATIVE_PREFIXES = ["⚡", "🔥", "⚖️"];
const isNarrativeLine = (s) => NARRATIVE_PREFIXES.some(p => s.trimStart().startsWith(p));

const IntlStandingsBody = ({ body }) => {
  const blocks = body.split("\n\n").filter(Boolean);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 14 }}>
      {blocks.map((block, bi) => {
        const lines = block.trim().split("\n").filter(Boolean);
        if (!lines.length) return null;
        const header    = lines[0];
        const dataLines = lines.slice(1).filter(l => !isNarrativeLine(l));
        const highlight = lines.slice(1).find(isNarrativeLine);
        return (
          <div key={bi} style={{
            background: "var(--surface-2)",
            border: "1px solid var(--border)",
            borderRadius: 8,
            padding: "14px 16px",
          }}>
            {/* League header */}
            <div style={{
              fontSize: 13, fontWeight: 800, letterSpacing: "0.06em",
              marginBottom: 12, paddingBottom: 8,
              borderBottom: "1px solid var(--border)",
              color: "var(--text-1)",
            }}>
              {header}
            </div>

            {/* Team rows */}
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              {dataLines.map((row, ri) => {
                const trimmed = row.trim();
                const match = trimmed.match(/^(\S+)\s+(.+?)\s{2,}(\d+V-\d+D)$/);
                const medal  = match ? match[1] : trimmed.slice(0, 2);
                const team   = match ? match[2].trim() : trimmed;
                const record = match ? match[3] : "";
                const [wStr, lStr] = record.split("-");
                const wins   = parseInt(wStr) || 0;
                const losses = parseInt(lStr) || 0;
                const mc     = MEDAL_COLORS[ri];
                const isTop3 = ri < 3;
                return (
                  <div key={ri} style={{
                    display: "flex", alignItems: "center", gap: 8,
                    padding: "5px 8px", borderRadius: 4,
                    background: isTop3 ? (mc + "11") : "transparent",
                  }}>
                    <span style={{ width: 22, fontSize: 13, flexShrink: 0, textAlign: "center" }}>{medal}</span>
                    <span style={{ flex: 1, fontSize: 13, fontWeight: isTop3 ? 600 : 400, color: isTop3 ? "var(--text-1)" : "var(--text-2)" }}>
                      {team}
                    </span>
                    {record && (
                      <span style={{ fontSize: 12, flexShrink: 0 }}>
                        <span style={{ color: "var(--success)", fontWeight: 700 }}>{wins}V</span>
                        <span style={{ color: "var(--text-2)" }}>-</span>
                        <span style={{ color: "var(--danger)", fontWeight: 700 }}>{losses}D</span>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Narrative highlight */}
            {highlight && (
              <div style={{
                marginTop: 10, padding: "6px 10px",
                background: "var(--amber-dim)", borderRadius: "var(--radius-xs)",
                fontSize: 11, color: "var(--text-2)", fontStyle: "italic",
              }}>
                {highlight.trim()}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

// ── Youth scouting report renderer ───────────────────────────────────────────
const POS_COLORS = { TOP: "#f97316", JUNGLE: "#22c55e", MID: "#3b82f6", ADC: "#ec4899", SUPPORT: "#a78bfa" };

const ScoutingReportBody = ({ body }) => {
  const lines = body.split("\n").filter(Boolean);
  // Find prospect blocks: lines containing "Rating" are part of a prospect
  const prospects = [];
  let current = null;
  for (const line of lines) {
    const nameMatch = line.match(/^([🛡️🌲⚡🏹💊])\s(.+?)\s\((.+?),\s(\d+(?:\.\d+)?)\s ans\)\s—\s(\w+)/u);
    if (nameMatch) {
      if (current) prospects.push(current);
      current = { icon: nameMatch[1], name: nameMatch[2], nat: nameMatch[3], age: nameMatch[4], pos: nameMatch[5], detail: "" };
    } else if (current && line.trim().startsWith("Rating")) {
      current.detail = line.trim().replace(/^Rating\s/, "").replace("·", "·");
    } else if (!current) {
      // intro / footer lines handled separately
    }
  }
  if (current) prospects.push(current);

  const intro  = lines.find(l => l.includes("méritent votre attention") || l.includes("Rapport de scouting"));
  const footer = lines.find(l => l.startsWith("Ces joueurs") || l.startsWith("Suivez") || l.startsWith("Note"));

  return (
    <div>
      {intro && <div style={{ fontSize: 13, color: "var(--text-2)", marginBottom: 18 }}>{intro}</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {prospects.map((p, i) => {
          const posColor = POS_COLORS[p.pos] || "var(--accent)";
          return (
            <div key={i} style={{
              display: "flex", alignItems: "center", gap: 14,
              padding: "12px 16px",
              background: "var(--surface-2)",
              border: "1px solid var(--border)",
              borderLeft: `3px solid ${posColor}`,
              borderRadius: 6,
            }}>
              <div style={{ fontSize: 22, width: 32, textAlign: "center", flexShrink: 0 }}>{p.icon}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
                  <span style={{ fontWeight: 700, fontSize: 14 }}>{p.name}</span>
                  <span style={{ fontSize: 11, color: "var(--text-2)" }}>{p.nat} · {p.age} ans</span>
                  <span style={{
                    fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 3,
                    background: posColor + "22", color: posColor,
                  }}>{p.pos}</span>
                </div>
                {p.detail && (
                  <div style={{ fontSize: 12, color: "var(--text-2)" }}>
                    {p.detail.split("·").map((part, j) => (
                      <span key={j}>
                        {j > 0 && <span style={{ margin: "0 6px", opacity: 0.4 }}>·</span>}
                        <span style={part.includes("Potentiel") ? { color: "#fbbf24", fontWeight: 600 } : {}}>{part.trim()}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {footer && (
        <div style={{
          marginTop: 16, padding: "10px 14px",
          background: "var(--success-dim)", border: "1px solid var(--success-border)",
          borderRadius: 6, fontSize: 12, color: "var(--text-2)", fontStyle: "italic",
        }}>
          {footer}
        </div>
      )}
    </div>
  );
};

const MessageDetail = ({ msg, onBack, children }) => {
  const color = getColor(msg.sender);
  return (
    <motion.div
      key={msg.id}
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.15 }}
      style={{ height: "100%", display: "flex", flexDirection: "column" }}
    >
      {/* Back button */}
      <button
        onClick={onBack}
        style={{ display: "flex", alignItems: "center", gap: 6, background: "none", border: "none", color: "var(--text-2)", cursor: "pointer", fontSize: 13, padding: "0 0 14px 0", width: "fit-content" }}
      >
        <ArrowLeft size={14} /> Retour
      </button>

      {/* Header */}
      <div style={{ display: "flex", gap: 14, alignItems: "flex-start", marginBottom: 20, paddingBottom: 20, borderBottom: "1px solid var(--border)" }}>
        <div style={{
          width: 48, height: 48, borderRadius: "50%", flexShrink: 0,
          background: color + "22", border: `2px solid ${color}66`,
          display: "flex", alignItems: "center", justifyContent: "center",
          fontSize: 14, fontWeight: 800, color,
        }}>
          {getAvatar(msg.sender)}
        </div>
        <div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>{msg.sender}</div>
          <div style={{ fontSize: 12, color: "var(--text-2)", marginTop: 2 }}>{messageDate(msg)}</div>
        </div>
      </div>

      <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 16 }}>{msg.subject}</div>

      <div className="inbox-actions">{children}</div>

      {msg.type === TYPE_INTL
        ? <IntlStandingsBody body={msg.body} />
        : msg.sender === "Cellule de Recrutement" && msg.type !== "scouting_report"
        ? <ScoutingReportBody body={msg.body} />
        : <div style={{ fontSize: 14, lineHeight: 1.8, color: "var(--text-2)", whiteSpace: "pre-wrap" }}>{msg.body}</div>
      }
    </motion.div>
  );
};

const categories = {
  board: "Direction", market: "Mercato", scouting: "Scouting",
  finance: "Finances", international: "International", match_preview: "Avant-match", soloq: "Communauté", other: "Autres",
};

function categoryOf(message) {
  if (message.type === "transfer_offer" || /mercato/i.test(message.subject)) return "market";
  if (message.sender === "Cellule de Recrutement") return "scouting";
  if (["Directeur Financier", "Manager Financier"].includes(message.sender) ||
      /trésorerie|club en déficit/i.test(message.subject)) return "finance";
  return Object.hasOwn(categories, message.type) ? message.type : "other";
}

function messageDate(message) {
  return [message.season, message.split && `Split ${message.split}`,
    message.week > 0 ? `Semaine ${message.week}` : "Inter-split"].filter(Boolean).join(" · ");
}

const destinations = {
  market: ["negotiations", "Ouvrir les négociations"],
  scouting: ["scouting", "Ouvrir le scouting"],
  finance: ["finances", "Ouvrir les finances"],
};

function TrainingSuggestions({ message }) {
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  if (!message.training_week || !message.match_plan?.training?.length) return null;

  async function addPick(role) {
    setBusy(true);
    try {
      const { data } = await API_CLIENT.post(`/inbox/${message.id}/training`, null, { params: { role } });
      setFeedback(`${data.champion} programmé au scrim ${data.slot}.`);
    } catch (error) {
      setFeedback(error.response?.data?.detail || "Impossible de programmer ce champion.");
    } finally {
      setBusy(false);
    }
  }

  return <section>
    <h3>Champions à travailler en scrim</h3>
    {message.match_plan.training.map(({ role, champion }) => <button key={role} type="button"
      className="btn-secondary" disabled={busy} onClick={() => addPick(role)}>{role} · {champion}</button>)}
    {feedback && <p role="status">{feedback}</p>}
  </section>;
}

const InboxPage = ({ onUnreadChange, onNavigate }) => {
  const [messages, setMessages] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [view, setView] = useState("all");
  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const unread = messages.filter(message => !message.archived && !message.read).length;
  const selected = messages.find(message => message.id === selectedId);
  const destination = selected && destinations[categoryOf(selected)];

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await API_CLIENT.get("/inbox");
      setMessages(data.messages);
    } catch {
      setError("Impossible de charger la boîte mail.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!loading) onUnreadChange?.(unread);
  }, [loading, unread, onUnreadChange]);

  async function updateMessage(message, field, value) {
    setBusy(true);
    setError("");
    try {
      const endpoint = field === "read" ? "read" : "archive";
      const { data } = await API_CLIENT.post(`/inbox/${message.id}/${endpoint}`, null, {
        params: { [field]: value },
      });
      setMessages(previous => previous.map(item => item.id === message.id ? { ...item, ...data.message } : item));
      if (field === "archived") setSelectedId(null);
    } catch {
      setError("Impossible de mettre à jour le message.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(message, choice) {
    setBusy(true);
    setError("");
    try {
      const { data } = await API_CLIENT.post(`/inbox/${message.id}/decision`, null, { params: { choice } });
      setMessages(items => items.map(item => item.id === message.id ? data.message : item));
    } catch (e) {
      setError(e.response?.data?.detail || "La décision n’a pas pu être enregistrée.");
    } finally {
      setBusy(false);
    }
  }

  async function markAllRead() {
    setBusy(true);
    setError("");
    try {
      await API_CLIENT.post("/inbox/read-all");
      setMessages(previous => previous.map(message => message.archived ? message : { ...message, read: true }));
    } catch {
      setError("Impossible de marquer les messages comme lus.");
    } finally {
      setBusy(false);
    }
  }

  const normalize = value => String(value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const term = normalize(query.trim());
  const pending = m => !m.archived && ((m.conversation && !m.choice && !m.outcome) || (m.offer_id && m.offer_status==="pending"));
  const filtered = messages.filter(message =>
    Boolean(message.archived) === (view === "archive") &&
    (view !== "unread" || !message.read) &&
    (view !== "pending" || pending(message)) &&
    (category === "all" || categoryOf(message) === category) &&
    (!term || normalize(`${message.subject} ${message.sender} ${message.body}`).includes(term))
  );

  return (
    <section className="club-inbox" aria-label="Boîte mail">
      <header className="inbox-toolbar">
        <h1 className="font-heading"><Envelope size={24} /> Boîte mail</h1>
        <button type="button" className="btn-secondary" disabled={!unread || busy}
          onClick={markAllRead}><CheckCircle size={16} /> Tout marquer comme lu</button>
      </header>
      {error && <div role="alert" className="inbox-error">{error}
        <button type="button" className="btn-secondary" onClick={load}>Actualiser</button>
      </div>}
      <div className="inbox-panels" data-open={Boolean(selected)}>
        <div className="inbox-list-panel">
          <div className="inbox-filters">
            <div className="inbox-tabs" style={{display:"flex",flexWrap:"wrap"}} role="group" aria-label="Dossiers">
              {[["all", "Reçus"], ["unread", `Non lus (${unread})`], ["pending", "À traiter ("+messages.filter(pending).length+")"], ["archive", "Archives"]].map(([id, label]) => (
                <button type="button" key={id} aria-pressed={view === id}
                  onClick={() => { setView(id); setSelectedId(null); }}>{label}</button>
              ))}
            </div>
            <input type="search" aria-label="Rechercher dans les messages" placeholder="Rechercher un message"
              value={query} onChange={event => setQuery(event.target.value)} />
            <select aria-label="Catégorie" value={category} onChange={event => setCategory(event.target.value)}>
              <option value="all">Toutes les catégories</option>
              {Object.entries(categories).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
            </select>
          </div>
          <div className="inbox-list">
            {loading ? <p className="inbox-empty" role="status">Chargement…</p>
              : filtered.length === 0 ? <p className="inbox-empty">Aucun message dans cette vue.</p>
                : filtered.map(message => <MessageRow key={message.id} msg={message}
                  selected={selectedId === message.id} disabled={busy} onClick={() => {
                    setSelectedId(message.id);
                    if (!message.read && !message.archived) updateMessage(message, "read", true);
                  }} />)}
          </div>
        </div>
        <div className="inbox-reader">
          <AnimatePresence mode="wait">
            {selected ? <MessageDetail key={selected.id} msg={selected} onBack={() => setSelectedId(null)}>
              {selected.type === "match_preview" && <TrainingSuggestions key={selected.id} message={selected} />}
              {selected.conversation && <section className="conversation" aria-label="Décision de vestiaire">
                <strong>Entretien de vestiaire</strong>
                {selected.outcome || selected.choice ? <p role="status">{selected.outcome ||
                  "Titularisation promise · vérification au prochain match"}</p> : <>
                  <p>Décision valable jusqu’au prochain match.</p>
                  {Object.entries(selected.choices).map(([id, label]) =>
                    <button className="btn-secondary" type="button" disabled={busy} key={id}
                      onClick={() => decide(selected, id)}>{label}</button>)}
                </>}
              </section>}
              {selected.offer_id && <p role="status">{({
                pending: "Réponse attendue", answered: "Réponse envoyée",
                accepted: "Offre acceptée", rejected: "Offre refusée",
                withdrawn: "Offre retirée", cancelled: "Offre annulée",
                closed: "Offre clôturée",
              })[selected.offer_status]}</p>}
              {selected.scout_status === "signed" && <p role="status">Le joueur a rejoint votre équipe.</p>}
              {selected.scout_status === "unavailable" && <p role="status">Ce prospect est sorti du vivier.</p>}
              {selected.scout_status === "signed" && (
                <button type="button" className="btn-primary" onClick={() => onNavigate?.("roster")}>
                  Voir l’effectif
                </button>
              )}
              {destination && (!selected.offer_id || selected.offer_status === "pending") &&
                (!selected.scout_status || selected.scout_status === "available") &&
                <button type="button" className="btn-primary"
                  onClick={() => onNavigate?.(destination[0], selected.offer_id || selected.scout_player_id)}>
                  {selected.offer_id ? "Ouvrir cette offre" : selected.scout_player_id ? "Voir le prospect" : destination[1]}
                </button>}
              <button type="button" className="btn-secondary" disabled={busy}
                onClick={() => updateMessage(selected, "read", !selected.read)}>
                {selected.read ? "Marquer comme non lu" : "Marquer comme lu"}
              </button>
              <button type="button" className="btn-secondary" disabled={busy}
                onClick={() => updateMessage(selected, "archived", !selected.archived)}>
                {selected.archived ? "Restaurer" : "Archiver"}
              </button>
            </MessageDetail> : <div className="inbox-empty inbox-placeholder">
              <EnvelopeOpen size={42} /> Sélectionne un message
            </div>}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
};

export default InboxPage;
