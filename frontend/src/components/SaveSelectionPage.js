import React, { useState, useEffect } from "react";
import { motion } from "framer-motion";
import axios from "axios";
import { API, API_CLIENT, useSession } from "../shared";
import TeamLogo from "./TeamLogo";
import LeaguePicker, { LEAGUE_META } from "./LeaguePicker";

const LEAGUES = ["LEC", "LCS", "LCK", "LPL", "CBLOL"];

function MultiplayerSlots({ onEnterSession }) {
  const { sid: savedSid, code: savedCode, username: savedUsername, setSession, clearSession } = useSession();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState(null); // null | "create" | "join"
  const [username, setUsername] = useState("");
  const [league, setLeague] = useState("LEC");
  const [joinCode, setJoinCode] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Listing is public — do it without session_id so the API_CLIENT doesn't
    // short-circuit with a stale session.
    axios.get(API + "/mp2/sessions")
      .then(r => setSessions((r.data || []).filter(s => s.phase !== "finished")))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleCreate = async () => {
    if (!username.trim()) { setError("Entrez votre pseudo"); return; }
    setBusy(true); setError(null);
    try {
      const res = await API_CLIENT.post("/mp2/create", { league, username: username.trim() });
      const { sid, code, token } = res.data;
      setSession({ sid, code, token, username: username.trim() });
      onEnterSession?.();
    } catch (e) { setError(e?.response?.data?.detail || "Erreur"); }
    finally { setBusy(false); }
  };

  const handleJoin = async (codeArg) => {
    // codeArg may be a string (passed explicitly) or a React SyntheticEvent
    // (when this is wired directly as an onClick handler). Normalize.
    const codeStr = typeof codeArg === "string" ? codeArg : "";
    const finalCode = (codeStr || joinCode).trim().toUpperCase();
    if (!username.trim()) { setError("Entrez votre pseudo"); return; }
    if (!finalCode) { setError("Entrez le code"); return; }
    setBusy(true); setError(null);
    try {
      // First try reconnect — if the pseudo already exists in this session,
      // reuse its token. Otherwise fall back to creating a new slot via /join.
      try {
        const r = await API_CLIENT.post("/mp2/reconnect", {
          code: finalCode, username: username.trim(),
        });
        const { sid, code: respCode, token, username: respName } = r.data;
        setSession({ sid, code: respCode, token, username: respName || username.trim() });
        onEnterSession?.();
        return;
      } catch (reconnectErr) {
        // 404 from /reconnect = pseudo not in session → fall through to /join.
        if (reconnectErr?.response?.status !== 404) throw reconnectErr;
      }
      const res = await API_CLIENT.post("/mp2/join", { code: finalCode, username: username.trim() });
      const { sid, code: respCode, token } = res.data;
      setSession({ sid, code: respCode, token, username: username.trim() });
      onEnterSession?.();
    } catch (e) { setError(e?.response?.data?.detail || "Code invalide"); }
    finally { setBusy(false); }
  };

  // Reconnexion: récupère le token d'un joueur déjà inscrit par son pseudo.
  // Utilisé quand on clique un badge pseudo (ex: "test", "apercu") ou qu'on
  // tape un pseudo déjà présent dans la session.
  const handleReconnect = async (code, pseudo) => {
    const finalCode = (code || joinCode).trim().toUpperCase();
    const finalName = (pseudo || username).trim();
    if (!finalName) { setError("Entrez votre pseudo"); return; }
    if (!finalCode) { setError("Entrez le code"); return; }
    setBusy(true); setError(null);
    try {
      const res = await API_CLIENT.post("/mp2/reconnect", { code: finalCode, username: finalName });
      const { sid, code: respCode, token, username: respName } = res.data;
      setSession({ sid, code: respCode, token, username: respName || finalName });
      onEnterSession?.();
    } catch (e) {
      setError(e?.response?.data?.detail || "Reconnexion impossible");
    } finally { setBusy(false); }
  };

  // Handler "intelligent" pour les cartes de sessions existantes: si le
  // pseudo saisi correspond déjà à un joueur de la session → reconnect,
  // sinon → join classique (nouveau slot).
  const handleJoinOrReconnect = async (sess) => {
    const name = username.trim();
    if (!name) { setError("Entrez votre pseudo"); return; }
    const existing = (sess.players || []).some(
      p => (p || "").toLowerCase() === name.toLowerCase()
    );
    if (existing) return handleReconnect(sess.code, name);
    return handleJoin(sess.code);
  };

  const phaseLabel = (p) => ({ waiting: "Attente", team_pick: "Sélection", regular: "Saison", playoffs: "Playoffs" }[p] || p);

  return (
    <div style={{ marginTop: 40, width: "100%", maxWidth: 900, margin: "40px auto 0" }}>
      <div style={{ color: "var(--text-2)", fontSize: 12, textTransform: "uppercase", letterSpacing: 2, marginBottom: 16, textAlign: "center" }}>
        Multijoueur
      </div>
      <div style={{ display: "flex", gap: 16, justifyContent: "center", flexWrap: "wrap" }}>

        {/* Session en cours (restaurée via SessionProvider) */}
        {savedSid && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
            style={cardStyle("#1e3a5f", "#2563eb44")}
          >
            <div style={{ color: "#4a90d9", fontSize: 11, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>Session en cours</div>
            <div style={{ color: "#e0e0e0", fontWeight: 700, fontSize: 15, marginBottom: 4 }}>
              {savedUsername || "Joueur"}
            </div>
            <div style={{ color: "#888", fontSize: 12, marginBottom: 16, fontFamily: "monospace", letterSpacing: 2 }}>
              {savedCode || savedSid.slice(0, 8) + "…"}
            </div>
            <button className="btn-primary" onClick={() => onEnterSession?.()}
              style={{ padding: "10px 0", width: "100%", marginBottom: 8 }}>
              Entrer dans la session
            </button>
            <button onClick={clearSession}
              style={{ background: "none", border: "1px solid var(--danger)", color: "var(--danger)", borderRadius: 4, padding: "6px 0", fontSize: 12, cursor: "pointer", width: "100%" }}>
              Quitter la session
            </button>
          </motion.div>
        )}

        {/* Sessions actives sur le serveur */}
        {!loading && sessions.map((s, i) => (
          <motion.div key={s.sid} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}
            style={cardStyle()}
          >
            <div style={{ color: "var(--text-2)", fontSize: 11, textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 }}>
              {s.league} · {phaseLabel(s.phase)}
            </div>
            <div style={{ color: "#4a90d9", fontWeight: 800, fontSize: 22, letterSpacing: 4, fontFamily: "monospace", marginBottom: 8 }}>
              {s.code}
            </div>
            <div style={{ color: "var(--text-2)", fontSize: 12, marginBottom: 4 }}>
              Semaine {s.current_week} · {s.players?.length || 0} joueur(s)
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 12 }}>
              {(s.players || []).map((p, j) => (
                <button
                  key={j}
                  type="button"
                  onClick={() => handleReconnect(s.code, p)}
                  disabled={busy}
                  title={`Se reconnecter comme ${p}`}
                  style={{
                    background: "#1a1a2e", border: "1px solid #333", borderRadius: 4,
                    padding: "2px 8px", fontSize: 11, color: "#aaa",
                    cursor: busy ? "wait" : "pointer",
                    fontFamily: "inherit",
                  }}
                  onMouseEnter={e => { e.currentTarget.style.borderColor = "#4a90d9"; e.currentTarget.style.color = "#e0e0e0"; }}
                  onMouseLeave={e => { e.currentTarget.style.borderColor = "#333"; e.currentTarget.style.color = "#aaa"; }}
                >
                  {p}
                </button>
              ))}
            </div>
            {/* Si déjà connecté à cette session, bouton "Entrer" */}
            {savedSid === s.sid ? (
              <button className="btn-primary" style={{ padding: "8px 0", width: "100%" }}
                onClick={() => onEnterSession?.()}>
                Entrer
              </button>
            ) : mode === `join-${s.sid}` ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <input style={inputStyle} value={username} onChange={e => setUsername(e.target.value)}
                  placeholder="Votre pseudo" maxLength={20} />
                {error && <div style={{ color: "#ef4444", fontSize: 12 }}>{error}</div>}
                <button className="btn-primary" style={{ padding: "8px 0" }}
                  onClick={() => handleJoinOrReconnect(s)} disabled={busy}>
                  {(s.players || []).some(p => (p || "").toLowerCase() === username.trim().toLowerCase() && username.trim())
                    ? "Se reconnecter"
                    : "Rejoindre"}
                </button>
                <button style={cancelBtnStyle} onClick={() => setMode(null)}>Annuler</button>
              </div>
            ) : (
              <button className="btn-primary" style={{ padding: "8px 0", width: "100%" }}
                onClick={() => { setMode(`join-${s.sid}`); setError(null); }}>
                Rejoindre
              </button>
            )}
          </motion.div>
        ))}

        {/* Créer une nouvelle partie */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
          style={cardStyle()}>
          <div style={{ color: "var(--text-2)", fontSize: 11, textTransform: "uppercase", letterSpacing: 1, marginBottom: 12 }}>
            Nouvelle partie
          </div>
          {mode === "create" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <input style={inputStyle} value={username} onChange={e => setUsername(e.target.value)}
                placeholder="Votre pseudo" maxLength={20} />
              <select style={inputStyle} value={league} onChange={e => setLeague(e.target.value)}>
                {LEAGUES.map(l => <option key={l} value={l}>{l}</option>)}
              </select>
              {error && <div style={{ color: "#ef4444", fontSize: 12 }}>{error}</div>}
              <button className="btn-primary" style={{ padding: "10px 0" }} onClick={handleCreate} disabled={busy}>
                {busy ? "…" : "Créer"}
              </button>
              <button style={cancelBtnStyle} onClick={() => { setMode(null); setError(null); }}>Annuler</button>
            </div>
          ) : mode === "join" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <input style={inputStyle} value={username} onChange={e => setUsername(e.target.value)}
                placeholder="Votre pseudo" maxLength={20} />
              <input style={{ ...inputStyle, textTransform: "uppercase", letterSpacing: 4, fontSize: 18 }}
                value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase())}
                placeholder="CODE" maxLength={6} />
              {error && <div style={{ color: "#ef4444", fontSize: 12 }}>{error}</div>}
              <button className="btn-primary" style={{ padding: "10px 0" }} onClick={handleJoin} disabled={busy}>
                {busy ? "…" : "Rejoindre"}
              </button>
              <button style={cancelBtnStyle} onClick={() => { setMode(null); setError(null); }}>Annuler</button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button className="btn-primary" style={{ padding: "10px 0" }} onClick={() => { setMode("create"); setError(null); }}>
                Créer une partie
              </button>
              <button className="btn-secondary" style={{ padding: "9px 0" }} onClick={() => { setMode("join"); setError(null); }}>
                Rejoindre par code
              </button>
            </div>
          )}
        </motion.div>

      </div>
    </div>
  );
}

const cardStyle = (bg = "var(--bg-card)", border = "1px solid var(--border)") => ({
  background: bg, border, borderRadius: 8, padding: 24, width: 220,
  minHeight: 180, display: "flex", flexDirection: "column", justifyContent: "space-between",
});
const inputStyle = {
  background: "#0d0d1a", border: "1px solid #333", borderRadius: 6,
  color: "#e0e0e0", padding: "8px 10px", fontSize: 14, outline: "none", width: "100%", boxSizing: "border-box",
};
const cancelBtnStyle = {
  background: "transparent", border: "1px solid #333", borderRadius: 6,
  color: "#666", padding: "7px 0", fontSize: 13, cursor: "pointer",
};

const SaveSelectionPage = ({ onLoad, onNew, onEnterSession }) => {
  const [saves, setSaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pendingSlot, setPendingSlot] = useState(null); // slot awaiting league selection

  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    axios.get(API + "/saves", { signal: controller.signal }).then(r => setSaves(r.data))
      .catch(() => { if (!controller.signal.aborted) setError("Impossible de lire les sauvegardes."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  const run = async action => {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (e) { setError(e.response?.data?.detail || "Opération impossible. Vérifie le serveur."); }
    finally { setBusy(false); }
  };
  const handleLoad = slot => run(() => onLoad(slot));
  const handleNew = slot => setPendingSlot(slot);
  const handleLeagueConfirm = league => {
    const slot = pendingSlot;
    const overwrite = saves.some(s => s.slot === slot && s.exists);
    if (overwrite
        && !window.confirm(`Remplacer la carrière de l’emplacement ${slot} ?`)) return;
    setPendingSlot(null);
    return run(() => onNew(slot, league, overwrite));
  };
  const handleDelete = slot => {
    if (!window.confirm(`Supprimer définitivement la sauvegarde ${slot} et sa copie de secours ?`)) return;
    return run(async () => {
      await axios.delete(API + `/saves/${slot}`);
      setSaves(prev => prev.map(s => s.slot === slot ? { slot, exists: false } : s));
    });
  };
  const restore = slot => {
    if (!window.confirm("Remplacer la version actuelle par la copie précédente ?")) return;
    return run(async () => {
      await axios.post(API + `/saves/${slot}/restore`);
      await onLoad(slot);
    });
  };

  const phaseLabel = (p) => p === "playoffs" ? "Playoffs" : p === "offseason" ? "Hors-saison" : "Saison régulière";

  return (
    <div className="team-picker career-entrance">
      {pendingSlot !== null && (
        <LeaguePicker
          onSelect={handleLeagueConfirm}
          onCancel={() => setPendingSlot(null)}
        />
      )}
      <motion.header initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} className="career-entrance-header">
        <h1>League Manager <span>26</span></h1>
        <p>Choisissez une sauvegarde ou commencez une nouvelle carrière.</p>
      </motion.header>

      {error && <p role="alert" style={{ color: "var(--danger)" }}>{error}</p>}
      {loading ? (
        <div style={{ textAlign: "center", color: "var(--text-2)", marginTop: 40 }}>Chargement...</div>
      ) : (
        <div className="career-saves">
          {saves.map((s, idx) => (
            <motion.div
              key={s.slot}
              initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: idx * 0.08 }}
              className="card career-slot" data-filled={s.exists}
            >
              <div>
              <div className="v-head">
                <h2 className="career-slot-title">Sauvegarde {s.slot}</h2>
                {s.season && <span className="chip chip-accent">{s.season} · Split {s.split}</span>}
              </div>
                {s.damaged ? <p role="alert">Fichier endommagé</p> : s.exists ? (
                  <>
                    <div style={{ marginBottom: 8 }}>
                      <TeamLogo teamId={s.user_team} abbr={s.team_abbr} size={56} />
                    </div>
                    <div style={{ color: "var(--text-1)", fontWeight: 600, marginBottom: 4 }}>{s.team_name}</div>
                    <div style={{ color: "var(--text-2)", fontSize: 13 }}>
                    {s.week > 0 && "Semaine "+s.week+" · "}{phaseLabel(s.phase)}
                    </div>
                    <div style={{ color: "var(--amber)", fontSize: 13, marginTop: 4 }}>
                      {s.wins}V – {s.losses}D
                  {Number.isFinite(s.budget) && <span className="v-sub"> · {s.budget.toLocaleString("fr-FR")} €</span>}
                    </div>
                    {s.league && (
                      <div style={{
                        display: "inline-block", marginTop: 8, padding: "2px 8px",
                        borderRadius: 4, fontSize: 11, fontWeight: 700, letterSpacing: 1,
                        background: (LEAGUE_META[s.league]?.color || "#888") + "22",
                        color: LEAGUE_META[s.league]?.color || "#888",
                        border: `1px solid ${LEAGUE_META[s.league]?.color || "#888"}44`
                      }}>
                        {LEAGUE_META[s.league]?.flag || ""} {s.league}
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{ color: "var(--text-2)", fontSize: 15, marginTop: 16 }}>Emplacement vide</div>
                )}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 20 }}>
                {s.exists ? (
                  <>
                    {s.backup && <button className="btn-secondary" disabled={busy} onClick={() => restore(s.slot)}>Restaurer la copie précédente</button>}
                    <button className="btn-primary" onClick={() => handleLoad(s.slot)} disabled={busy || s.damaged} style={{ padding: "10px 0" }}>
                      Charger
                    </button>
                    <button className="btn-secondary" onClick={() => handleNew(s.slot)} disabled={busy || s.damaged} style={{ padding: "8px 0", fontSize: 13 }}>
                      Nouvelle partie
                    </button>
                    <button
                      onClick={() => handleDelete(s.slot)} disabled={busy}
                      style={{ background: "none", border: "1px solid var(--danger)", color: "var(--danger)", borderRadius: 4, padding: "6px 0", fontSize: 12, cursor: "pointer" }}
                    >
                      Supprimer
                    </button>
                  </>
                ) : (
                  <button className="btn-primary" onClick={() => handleNew(s.slot)} disabled={busy || s.damaged} style={{ padding: "10px 0" }}>
                    Nouvelle partie
                  </button>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* ── Multijoueur ── */}
      <MultiplayerSlots onEnterSession={onEnterSession} />
    </div>
  );
};

export default SaveSelectionPage;
