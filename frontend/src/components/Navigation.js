import React, { useEffect, useRef, useState } from "react";
import {
  ArrowsClockwise, Calendar, ChartBar, ChartLine, ClockCounterClockwise, CurrencyDollar,
  Envelope, List, MagnifyingGlass, ShoppingCart, Strategy, Sword, Target, Trophy, Users, X
} from "@phosphor-icons/react";
import { formatMoney } from "../shared";
import TeamLogo from "./TeamLogo";

const NAV_GROUPS = [
  { title: "Club", items: [
    { id: "dashboard", label: "Tableau de bord", icon: ChartBar },
    { id: "roster", label: "Effectif", icon: Users },
    { id: "tactics", label: "Tactiques", icon: Strategy },
    { id: "training", label: "Entraînement", icon: Target },
  ] },
  { title: "Compétition", items: [
    { id: "schedule", label: "Calendrier", icon: Calendar },
    { id: "standings", label: "Classement", icon: Trophy },
    { id: "playoffs", label: "Playoffs", icon: Sword },
    { id: "stats", label: "Stats", icon: ChartLine },
    { id: "history", label: "Historique", icon: ClockCounterClockwise },
  ] },
  { title: "Gestion", items: [
    { id: "negotiations", label: "Mercato", icon: ShoppingCart },
    { id: "scouting", label: "Scouting", icon: MagnifyingGlass },
    { id: "inbox", label: "Boîte mail", icon: Envelope },
    { id: "finances", label: "Finances", icon: CurrencyDollar },
  ] },
];

function NavGroups({ currentPage, onNavigate, unread, mobile = false }) {
  return NAV_GROUPS.map(({ title, items }) => (
    <div className="workspace-nav-group" key={title}>
      <div className="workspace-nav-label">{title}</div>
      {items.map(({ id, label, icon: Icon }) => (
        <button type="button" className="workspace-nav-item" key={id}
          data-testid={(mobile ? "nav-mobile-" : "nav-") + id}
          aria-current={currentPage === id ? "page" : undefined}
          onClick={() => onNavigate(id)}>
          <Icon size={18} weight={currentPage === id ? "fill" : "regular"} aria-hidden="true" />
          <span>{label}</span>
          {id === "inbox" && unread > 0 && (
            <span className="workspace-unread" aria-label={`${unread} messages non lus`}>{unread > 99 ? "99+" : unread}</span>
          )}
        </button>
      ))}
    </div>
  ));
}

const normalize = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function PageFinder({ navigate, teams, userTeam, champions, onProfile }) {
  const dialog = useRef(null);
  const input = useRef(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const matches = NAV_GROUPS.flatMap(group => group.items.map(item => ({ ...item, group: group.title })))
    .filter(item => normalize(item.label + " " + item.group).includes(normalize(query.trim())));
  if (query.trim()) {
    const pool = [...new Set(Object.values(champions || {}).flat().map(c => typeof c==="string"?c:c?.name).filter(Boolean))];
    const entities = [
      ...(userTeam.players || []).map(p => ({label:p.name, group:"Effectif", icon:Users, player:p})),
      ...(teams || []).map(t => ({label:t.name+" · "+t.abbr, group:"Club", icon:Trophy, team:t})),
      ...pool.map(name => ({label:name,group:"Champion",icon:Sword,champion:{name}})),
    ];
    matches.push(...entities.filter(e => normalize(e.label).includes(normalize(query.trim()))).slice(0,12)
      .map((item,i) => ({...item,id:"profile-"+i})));
  }
  function open() {
    setQuery("");
    setIndex(0);
    dialog.current.showModal();
    input.current.focus();
  }
  useEffect(() => {
    const shortcut = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" &&
          !document.querySelector("dialog[open], [aria-modal=true], .modal-overlay")) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    dialog.current.querySelector("[aria-selected=true]")?.scrollIntoView({block: "nearest"});
  }, [index, query]);
  function pick(id) {
    dialog.current.close();
    if (id.startsWith("profile-")) onProfile(matches.find(m => m.id===id));
    else navigate(id);
  }
  return <>
    <button className="page-finder-trigger" type="button" aria-label="Rechercher une page" onClick={open}>
      <MagnifyingGlass size={17}/><span>Accès rapide</span><kbd>Ctrl K</kbd>
    </button>
    <dialog ref={dialog} className="page-finder" aria-label="Accès rapide">
      <div>
        <MagnifyingGlass size={18}/>
        <input ref={input} placeholder="Page, effectif, club ou champion" role="combobox" aria-label="Page"
          aria-expanded="true" aria-controls="page-options" aria-activedescendant={matches[index] && "page-" + matches[index].id}
          value={query} onChange={e => { setQuery(e.target.value); setIndex(0); }}
          onKeyDown={e => {
            if (!matches.length) return;
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              pick(matches[index].id);
            }
            if (["ArrowUp", "ArrowDown"].includes(e.key)) {
              e.preventDefault();
              setIndex((index + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
            }
          }} />
        <button type="button" aria-label="Fermer la recherche" onClick={() => dialog.current.close()}><X size={18}/></button>
      </div>
      <ul role="listbox" id="page-options" aria-label="Pages">
        {matches.map(({id, icon: Icon, label, group}, i) =>
          <li role="option" key={id} id={"page-" + id} aria-selected={i === index} onClick={() => pick(id)}>
            <Icon size={18}/>{label}<small>{group}</small>
          </li>)}
      </ul>
      {!matches.length && <p role="status">Aucun résultat.</p>}
    </dialog>
  </>;
}

export default function Navigation({ teams, champions, onProfile, onContinue, continueLabel, currentPage, setCurrentPage, userTeam, onChangeSave, unreadInbox = 0, online, latency }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButton = useRef(null);
  const drawer = useRef(null);
  const group = NAV_GROUPS.find(item => item.items.some(page => page.id === currentPage));
  const heading = group?.items.find(page => page.id === currentPage)?.label;

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const closeOnEscape = event => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        menuButton.current?.focus();
      }
    };
    drawer.current?.querySelector("[aria-current]")?.focus();
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen]);

  function navigate(id) {
    setCurrentPage(id);
    setMobileOpen(false);
  }

  return (
    <>
      <header className="workspace-topbar">
        <button className="v-brand" aria-label="LM26 • Bureau" onClick={() => navigate("dashboard")}>LM<b>26</b></button>
        <nav className="v-links" aria-label="Navigation principale">
          {["dashboard","roster","scouting"].map(id => {
            const { icon: Icon, label } = NAV_GROUPS.flatMap(g => g.items).find(p => p.id === id);
            return <button key={id} data-testid={"nav-"+id} aria-current={currentPage === id ? "page" : undefined}
              onClick={() => navigate(id)}><Icon size={18}/>{label}</button>;
          })}
        </nav>
        <span className="sr-only">{heading}</span>
        {userTeam && (
          <div className="workspace-club">
            {online && <span className="network-quality" title="Temps aller-retour du serveur multijoueur">
              {latency == null ? "En ligne" : latency + " ms"}
            </span>}
            <PageFinder navigate={navigate} userTeam={userTeam} teams={teams} champions={champions} onProfile={onProfile}/>
            <button className="v-mail" aria-label={"Boîte mail, " + unreadInbox + " non lus"} onClick={() => navigate("inbox")}>
              <Envelope size={20}/>{unreadInbox > 0 && <b>{unreadInbox}</b>}
            </button>
            <div className="workspace-budget">
              <span>Budget</span><strong>{formatMoney(userTeam.budget)} €</strong>
            </div>
            <div className="workspace-club-identity">
              <TeamLogo teamId={userTeam.id} abbr={userTeam.abbr} size={27} />
              <strong>{userTeam.abbr}</strong>
            </div>
          </div>
        )}
        {onContinue && <button className="btn-primary v-continue" onClick={onContinue}>{continueLabel} →</button>}
        <button type="button" className="workspace-menu-toggle" ref={menuButton}
          onClick={() => setMobileOpen(!mobileOpen)} data-testid="mobile-menu-btn"
          aria-expanded={mobileOpen} aria-controls={mobileOpen ? "workspace-mobile-nav" : undefined}
          aria-label={mobileOpen ? "Fermer le menu" : "Ouvrir le menu"}>
          {mobileOpen ? <X size={21} /> : <List size={21} />}
        </button>
      </header>

      {mobileOpen && (
        <>
          <button type="button" className="workspace-scrim" tabIndex={-1}
            onClick={() => setMobileOpen(false)} aria-label="Fermer le menu" />
          <nav id="workspace-mobile-nav" ref={drawer} className="workspace-mobile-nav" aria-label="Toutes les pages">
            <NavGroups currentPage={currentPage} onNavigate={navigate} unread={unreadInbox} mobile />
            {onChangeSave && (
              <button type="button" className="workspace-nav-item workspace-exit" onClick={() => {
                setMobileOpen(false);
                onChangeSave();
              }}>
                <ArrowsClockwise size={18} aria-hidden="true" /> Quitter la sauvegarde
              </button>
            )}
          </nav>
        </>
      )}
    </>
  );
}
