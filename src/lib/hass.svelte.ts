// The live Home Assistant `hass` object, shared across the app.
//
// `watchHass` polls the parent document for it, and HA swaps the object
// on every state change, so the same poll also reacts to entity updates.
// Kept in a raw state cell: assigning it must never deep-proxy HA's
// internals, which the frontend mutates itself.
import { watchHass, type Hass } from "#lib/ha.js";

let hass = $state.raw<Hass | null>(null);

export const getHassInstance = () => hass;

type Listener = (hass: Hass) => void;
const listeners: Listener[] = [];
let started = false;

// Start the single poller for the whole app; safe to call repeatedly.
export const startHass = () => {
  if (started) return;
  started = true;
  watchHass((next) => {
    hass = next;
    for (const listener of listeners) listener(next);
  });
};

// Run `fn` on the current `hass` (if any) and on every subsequent one.
// Returns an unsubscribe.
export const onHass = (fn: Listener) => {
  listeners.push(fn);
  if (hass) fn(hass);
  return () => {
    const at = listeners.indexOf(fn);
    if (at !== -1) listeners.splice(at, 1);
  };
};
