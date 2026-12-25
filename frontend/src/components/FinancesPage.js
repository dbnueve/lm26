import React, { useState, useEffect, useCallback } from "react";
import { API_CLIENT } from "../shared";
import {
  CurrencyDollar, TrendDown, TrendUp,
  Trophy, Warning, ArrowClockwise, User
} from "@phosphor-icons/react";

/* ─────────────────────────────────────────────────────────
   Utilitaires
───────────────────────────────────────────────────────── */
const fmt = (n) => {
  if (n === undefined || n === null) return "0 €";
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M €";
  if (abs >= 1_000) return Math.round(n / 1000) + "K €";
  return n + " €";
};

const fmtSigned = (n) => (n >= 0 ? "+" : "") + fmt(n);

const POSITION_ORDER = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];
const posSort = (a, b) =>
  POSITION_ORDER.indexOf(a.position) - POSITION_ORDER.indexOf(b.position);

/* ─────────────────────────────────────────────────────────
   Sous-composants
───────────────────────────────────────────────────────── */
function KpiCard({ icon: Icon, label, value, sub, color, warning }) {
  return (
    <div style={{
      background: "var(--surface-2)",
      border: `1px solid ${warning ? "var(--danger)" : "var(--border)"}`,
      borderRadius: "var(--radius)",
      padding: "18px 20px",
      display: "flex",
      flexDirection: "column",
      gap: 6,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, color: color || "var(--text-2)", fontSize: 13 }}>
        <Icon size={16} weight="bold" />
        {label}
      </div>
      <div style={{ fontSize: 22, fontWeight: 700, color: warning ? "var(--danger)" : "var(--text-1)" }}>
        {value}
      </div>
      {sub && <div style={{ fontSize: 12, color: "var(--text-3)" }}>{sub}</div>}
    </div>
  );
}

function RunwayAlert({ runwayWeeks }) {
  if (runwayWeeks === null || runwayWeeks === undefined || runwayWeeks >= 4) return null;
  return (
    <div style={{
      background: "rgba(239,68,68,0.1)",
      border: "1px solid var(--danger)",
      borderRadius: "var(--radius)",
      padding: "12px 16px",
      display: "flex",
      alignItems: "center",
      gap: 10,
      color: "var(--danger)",
      fontSize: 13,
    }}>
      <Warning size={18} weight="fill" />
      <span>
        <strong>Trésorerie critique</strong> — au rythme actuel,
        le budget tient encore {runwayWeeks <= 0 ? "moins d'une" : runwayWeeks}{" "}
        semaine{runwayWeeks > 1 ? "s" : ""}.
        Envisagez des ventes ou des renégociations de contrats.
      </span>
    </div>
  );
}

function ContractRenewals({ roster, onRenew }) {
  const [playerId, setPlayerId] = useState("");
  const [salary, setSalary] = useState("");
  const [years, setYears] = useState(2);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const eligible = roster.filter(player => player.renewal_salary != null);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setFeedback("");
    try {
      const { data } = await API_CLIENT.post(`/finances/contracts/${playerId}/renew`, null, {
        params: { salary: Number(salary), years },
      });
      onRenew(data);
      setPlayerId("");
      setFeedback("Contrat renouvelé.");
    } catch (error) {
      setFeedback(error.response?.data?.detail || "Impossible de renouveler le contrat.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" style={{ padding: 16, marginBottom: 16 }}>
      <h3>Contrats à renouveler</h3>
      {eligible.length === 0 ? <p>Aucun contrat en dernière année ou expiré.</p> : (
        <form onSubmit={submit} style={{ display: "flex", flexWrap: "wrap", alignItems: "end", gap: 12 }}>
          <label>Joueur
            <select value={playerId} required disabled={busy} onChange={event => {
              const id = event.target.value;
              setPlayerId(id);
              setSalary(eligible.find(player => player.id === id)?.renewal_salary ?? "");
            }}>
              <option value="">Choisir un joueur</option>
              {eligible.map(player => <option key={player.id} value={player.id}>
                {player.name} · {player.contract_years === 0 ? "Expiré" : "Dernière année"}
              </option>)}
            </select>
          </label>
          <label>Salaire annuel (€)
            <input type="number" min={1} max={50000000} required value={salary} disabled={busy}
              onChange={event => setSalary(event.target.value)} />
          </label>
          <label>Nouveau contrat
            <select value={years} disabled={busy} onChange={event => setYears(Number(event.target.value))}>
              <option value={2}>2 ans</option><option value={3}>3 ans</option>
            </select>
          </label>
          <button type="submit" className="btn-primary" disabled={busy || !playerId}>Proposer</button>
        </form>
      )}
      {feedback && <p role="status">{feedback}</p>}
    </section>
  );
}

function WageTable({ roster }) {
  if (!roster || roster.length === 0) return (
    <div style={{ color: "var(--text-3)", fontSize: 13, padding: "16px 0" }}>Aucun joueur sous contrat.</div>
  );

  const sorted = [...roster].sort(posSort);
  const total = roster.reduce((s, p) => s + p.salary, 0);

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ color: "var(--text-3)", borderBottom: "1px solid var(--border)" }}>
            <th style={{ textAlign: "left", padding: "8px 0", fontWeight: 500 }}>Joueur</th>
            <th style={{ textAlign: "center", padding: "8px 0", fontWeight: 500 }}>Poste</th>
            <th style={{ textAlign: "right", padding: "8px 0", fontWeight: 500 }}>Salaire annuel</th>
            <th style={{ textAlign: "right", padding: "8px 0", fontWeight: 500 }}>Hebdo</th>
            <th style={{ textAlign: "center", padding: "8px 0", fontWeight: 500 }}>Contrat</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((p, i) => (
            <tr key={i} style={{ borderBottom: "1px solid var(--border-subtle, var(--border))" }}>
              <td style={{ padding: "9px 0", color: "var(--text-1)", display: "flex", alignItems: "center", gap: 8 }}>
                <User size={14} style={{ color: "var(--text-3)" }} />
                {p.name}
              </td>
              <td style={{ textAlign: "center", color: "var(--text-2)" }}>
                <span style={{
                  background: "var(--surface-3)",
                  padding: "2px 7px",
                  borderRadius: 4,
                  fontSize: 11,
                  fontWeight: 600,
                }}>{p.position}</span>
              </td>
              <td style={{ textAlign: "right", color: "var(--text-1)", fontWeight: 600 }}>{fmt(p.salary)}</td>
              <td style={{ textAlign: "right", color: "var(--text-3)" }}>{fmt(p.weekly)}</td>
              <td style={{ textAlign: "center", color: "var(--text-2)" }}>
                {p.contract_years} an{p.contract_years > 1 ? "s" : ""}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr style={{ borderTop: "2px solid var(--border)" }}>
            <td colSpan={2} style={{ padding: "9px 0", fontWeight: 700, color: "var(--text-1)" }}>Total</td>
            <td style={{ textAlign: "right", fontWeight: 700, color: "var(--danger)" }}>{fmt(total)}</td>
            <td style={{ textAlign: "right", fontWeight: 600, color: "var(--danger)" }}>{fmt(roster.reduce((sum, player) => sum + player.weekly, 0))}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function LedgerTable({ entries }) {
  if (!entries || entries.length === 0) return (
    <div style={{ color: "var(--text-3)", fontSize: 13, padding: "16px 0" }}>
      Aucune transaction enregistrée pour le moment.
    </div>
  );

  const kindColor = (kind) => {
    if (kind === "income" || kind === "prize") return "var(--success, #22c55e)";
    return "var(--danger)";
  };

  const kindIcon = (kind) => {
    if (kind === "prize") return <Trophy size={14} />;
    if (kind === "income") return <TrendUp size={14} />;
    return <TrendDown size={14} />;
  };

  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ color: "var(--text-3)", borderBottom: "1px solid var(--border)" }}>
            <th style={{ textAlign: "center", padding: "8px 0", fontWeight: 500, width: 60 }}>Sem.</th>
            <th style={{ textAlign: "left", padding: "8px 0", fontWeight: 500 }}>Libellé</th>
            <th style={{ textAlign: "right", padding: "8px 0", fontWeight: 500 }}>Montant</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id} style={{ borderBottom: "1px solid var(--border-subtle, var(--border))" }}>
              <td style={{ textAlign: "center", color: "var(--text-3)", padding: "8px 0" }}>S{e.week}</td>
              <td style={{ padding: "8px 0", color: "var(--text-2)", display: "flex", alignItems: "center", gap: 7 }}>
                <span style={{ color: kindColor(e.kind) }}>{kindIcon(e.kind)}</span>
                {e.label}
              </td>
              <td style={{ textAlign: "right", fontWeight: 600, color: kindColor(e.kind), padding: "8px 0" }}>
                {e.amount >= 0 ? "+" : ""}{fmt(e.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────
   Page principale
───────────────────────────────────────────────────────── */
export default function FinancesPage({ userTeam, showToast }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("overview");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await API_CLIENT.get("/finances");
      setData(res.data);
    } catch (e) {
      if (showToast) showToast("Erreur chargement finances", "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { load(); }, [load]);

  if (loading) return (
    <div style={{ padding: 40, color: "var(--text-2)", textAlign: "center" }}>Chargement…</div>
  );

  if (!data) return (
    <div style={{ padding: 40, color: "var(--text-3)", textAlign: "center" }}>Données non disponibles.</div>
  );

  const weeklyNet = data.weekly_net;
  const budgetWarning = data.budget < 0 || (data.runway_weeks !== null && data.runway_weeks < 4);

  const tabs = [
    { id: "overview", label: "Vue d'ensemble" },
    { id: "wages",    label: "Salaires" },
    { id: "ledger",   label: "Transactions" },
  ];

  return (
    <div style={{ padding: 0, maxWidth: 1220, margin: "0 auto" }}>
      {/* En-tête */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
          <CurrencyDollar size={22} weight="bold" style={{ color: "var(--accent)" }} />
          <h2 className="v-title">Finances</h2>
        </div>
        <div style={{ fontSize: 13, color: "var(--text-3)" }}>
          {userTeam?.name || "—"} · Split en cours
        </div>
      </div>

      <RunwayAlert runwayWeeks={data.runway_weeks} />
      {Number.isFinite(weeklyNet) && Number.isFinite(data.budget) && <section className="v-panel">
        <div className="v-head"><h3>Projection de trésorerie</h3><span className="v-sub">À solde hebdomadaire constant, hors opérations exceptionnelles</span></div>
        <div className="v-row">{[0,1,2,4].map(week => {
          const balance = data.budget + weeklyNet*week;
          return <div key={week}><p className="v-sub">{week ? "S+"+week : "Aujourd’hui"}</p>
            <b style={{color:balance<0?"var(--danger)":"var(--success)",fontSize:20}}>{fmt(balance)}</b></div>;
        })}</div>
      </section>}

      {/* Tabs */}
      <div style={{ display: "flex", flexWrap:"wrap", gap: 4, margin: "20px 0 24px", borderBottom: "1px solid var(--border)" }}>
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              background: "none",
              border: "none",
              borderBottom: tab === t.id ? "2px solid var(--accent)" : "2px solid transparent",
              padding: "8px 16px",
              cursor: "pointer",
              color: tab === t.id ? "var(--accent)" : "var(--text-2)",
              fontWeight: tab === t.id ? 600 : 400,
              fontSize: 14,
              transition: "color 0.15s",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Vue d'ensemble */}
      {tab === "overview" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {/* KPI grid */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
            <KpiCard
              icon={CurrencyDollar}
              label="Trésorerie"
              value={fmt(data.budget)}
              sub={data.runway_weeks !== null ? `${data.runway_weeks} semaine(s) de charges` : "Bilan positif"}
              color="var(--accent)"
              warning={budgetWarning}
            />
            <KpiCard
              icon={TrendUp}
              label="Revenus saison"
              value={fmt(data.season_income)}
              color="var(--success, #22c55e)"
            />
            <KpiCard
              icon={TrendDown}
              label="Dépenses saison"
              value={fmt(data.season_expenses)}
              color="var(--danger)"
            />
            <KpiCard
              icon={weeklyNet >= 0 ? TrendUp : TrendDown}
              label="Net hebdo"
              value={fmtSigned(weeklyNet)}
              sub={weeklyNet >= 0 ? "Cash-flow positif" : "Cash-flow négatif"}
              color={weeklyNet >= 0 ? "var(--success, #22c55e)" : "var(--danger)"}
            />
          </div>

          {/* Bilan saison */}
          <div style={{
            background: "var(--surface-2)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius)",
            padding: "18px 20px",
          }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text-1)", marginBottom: 14 }}>
              Bilan de saison
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <Row label="Revenus totaux" value={fmt(data.season_income)} color="var(--success, #22c55e)" />
          {data.annual_allocation > 0 && <Row label="Dont dotation annuelle" value={fmt(data.annual_allocation)} />}
          <p className="v-sub">À partir de la deuxième année, la direction finance jusqu’à cinq salaires de référence du club, dans la limite de la trésorerie initiale. Les primes de classement s’ajoutent après les playoffs.</p>
              <Row label="Charges totales" value={fmt(data.season_expenses)} color="var(--danger)" />
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8, marginTop: 4 }}>
                <Row
                  label="Résultat net"
                  value={fmtSigned(data.season_net)}
                  color={data.season_net >= 0 ? "var(--success, #22c55e)" : "var(--danger)"}
                  bold
                />
              </div>
            </div>
          </div>

          {/* Flux hebdo */}
          <div style={{
            background: "var(--surface-2)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius)",
            padding: "18px 20px",
          }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text-1)", marginBottom: 14 }}>
              Flux hebdomadaire
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <Row label="Charges salariales" value={`-${fmt(data.weekly_wages)}`} color="var(--danger)" />
              <div style={{ borderTop: "1px solid var(--border)", paddingTop: 8, marginTop: 4 }}>
                <Row
                  label="Net par semaine"
                  value={fmtSigned(weeklyNet)}
                  color={weeklyNet >= 0 ? "var(--success, #22c55e)" : "var(--danger)"}
                  bold
                />
              </div>
            </div>
          </div>

          
        </div>
      )}

      {/* Salaires */}
      {tab === "wages" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "12px 16px",
            background: "var(--surface-2)",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
          }}>
            <div style={{ fontSize: 13, color: "var(--text-2)" }}>
              Masse salariale annuelle
            </div>
            <div style={{ fontSize: 18, fontWeight: 700, color: "var(--danger)" }}>
              {fmt(data.total_annual_wages)}
            </div>
          </div>
          <div style={{
            background: "var(--surface-2)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius)",
            padding: "18px 20px",
          }}>
            <ContractRenewals roster={data.roster_wages} onRenew={setData} />
            <WageTable roster={data.roster_wages} />
          </div>
        </div>
      )}

      {/* Transactions */}
      {tab === "ledger" && (
        <div style={{
          background: "var(--surface-2)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius)",
          padding: "18px 20px",
        }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text-1)", marginBottom: 14 }}>
            20 dernières transactions
          </div>
          <LedgerTable entries={data.financial_ledger} />
        </div>
      )}
    </div>
  );
}

function Row({ label, value, color, bold }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
      <span style={{ color: "var(--text-2)" }}>{label}</span>
      <span style={{ color: color || "var(--text-1)", fontWeight: bold ? 700 : 500 }}>{value}</span>
    </div>
  );
}
