import React from "react";
import { X } from "@phosphor-icons/react";
import "./AnalysisProfiles.css";

export function ProfileHero({ title, subtitle, image, avatar, onClose }) {
  return <header className="champion-profile-hero detail-profile-hero"
    style={image ? { "--champion-splash": `url("${image}")` } : undefined}>
    <div className="detail-profile-identity">
      {avatar}
      <div className="champion-profile-identity">
        {subtitle && <p>{subtitle}</p>}
        <h2>{title}</h2>
      </div>
    </div>
    {onClose && <button type="button" className="champion-profile-close" onClick={onClose} aria-label="Fermer"><X size={20} /></button>}
  </header>;
}

export function ProfileTotals({ items }) {
  return <dl className="analysis-totals champion-profile-totals">
    {items.map(([label, value, accent]) => <div key={label} className={accent ? "champion-win-card" : undefined}>
      <dt>{label}</dt><dd>{value ?? "—"}</dd>
    </div>)}
  </dl>;
}

export function ProfileNav({ label, tabs, active, onChange }) {
  return <div className="champion-profile-toolbar"><nav aria-label={label}>
    {tabs.map(({ id, label: title, Icon }) => <button key={id} type="button" aria-pressed={id === active} onClick={() => onChange(id)}>
      {Icon && <Icon size={16} aria-hidden="true" />}{title}
    </button>)}
  </nav></div>;
}
