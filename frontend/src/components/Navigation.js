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

function Brand() {
  return (
    <div className="workspace-brand" aria-label="League Manager 26">
      <span className="workspace-monogram" aria-hidden="true">LM</span>
      <span aria-hidden="true">League Manager <strong>26</strong></span>
    </div>
  );
}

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

export default function Navigation({ currentPage, setCurrentPage, userTeam, onChangeSave, unreadInbox = 0 }) {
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
      <aside className="nav-desktop workspace-sidebar">
        <Brand />
        <nav className="workspace-nav" aria-label="Navigation principale">
          <NavGroups currentPage={currentPage} onNavigate={navigate} unread={unreadInbox} />
        </nav>
        {onChangeSave && (
          <button type="button" className="workspace-nav-item workspace-exit" onClick={onChangeSave}
            aria-label="Quitter la sauvegarde">
            <ArrowsClockwise size={18} aria-hidden="true" /> Quitter la sauvegarde
          </button>
        )}
      </aside>

      <header className="workspace-topbar">
        <div className="workspace-location">
          <span>{group?.title}</span><strong>{heading}</strong>
        </div>
        {userTeam && (
          <div className="workspace-club">
            <div className="workspace-budget">
              <span>Budget</span><strong>{formatMoney(userTeam.budget)}</strong>
            </div>
            <div className="workspace-club-identity">
              <TeamLogo teamId={userTeam.id} abbr={userTeam.abbr} size={27} />
              <strong>{userTeam.abbr}</strong>
            </div>
          </div>
        )}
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
          <nav id="workspace-mobile-nav" ref={drawer} className="workspace-mobile-nav" aria-label="Menu mobile">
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
