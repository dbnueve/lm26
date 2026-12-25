import React, { createContext, useContext, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft } from "@phosphor-icons/react";
import "./DetailPage.css";

const Outlet = createContext(null);

export function leaveDetails() {
  window.dispatchEvent(new Event("lm26:leave-details"));
}

// The previous page stays mounted so its filters and pending forms survive Back.
export function PageStack({ children }) {
  const [host, setHost] = useState(null);
  return <Outlet.Provider value={host}>
    <div className="page-origin">{children}</div>
    <div className="page-outlet" ref={setHost} />
  </Outlet.Provider>;
}

export default function DetailPage({ kind, title, onBack, children }) {
  const host = useContext(Outlet);
  const page = useRef(null);
  const close = useRef(onBack);
  close.current = onBack;
  useLayoutEffect(() => {
    if (!host) return;
    const node = page.current;
    const focus = document.activeElement;
    const y = window.scrollY;
    const previous = document.title;
    const leave = () => close.current();
    function key(event) {
      if (!node.nextElementSibling && event.key === "Escape" && !event.defaultPrevented &&
          !document.querySelector('dialog[open], [aria-modal="true"]')) leave();
    }
    node.focus({preventScroll:true});
    window.scrollTo(0, 0);
    window.addEventListener("keydown", key);
    window.addEventListener("lm26:leave-details", leave);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("lm26:leave-details", leave);
      document.title = previous;
      requestAnimationFrame(() => {
        if (focus?.isConnected && focus.getClientRects().length) {
          focus.focus({preventScroll:true});
          window.scrollTo(0, y);
        }
      });
    };
  }, [host]);
  useLayoutEffect(() => {
    if (host && !page.current.nextElementSibling) document.title = title + " · LM26";
  }, [host, title]);
  return host && createPortal(<section ref={page} className="detail-page" aria-label={title} tabIndex={-1}>
    <nav aria-label="Fil d’Ariane"><button type="button" onClick={onBack}><ArrowLeft size={17}/> Retour</button>
      <span>{kind}</span><strong>{title}</strong></nav>
    {children}
  </section>, host);
}
