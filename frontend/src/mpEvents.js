// Both the initial ready vote and a reconnect must resolve to the same participants.
export function ownMatch(schedule, id, team) {
  if (!id || !team) return null;
  return schedule.find(m => m.id === id && !m.played && (m.team1 === team || m.team2 === team)) || null;
}

export function needsGameRefresh(event) {
  return !["chat", "ping", "pong", "mp_draft_update", "ready_changed", "storage_status"].includes(event);
}
