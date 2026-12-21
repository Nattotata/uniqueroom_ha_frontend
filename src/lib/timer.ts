// Reading a Home Assistant `timer.*` entity for the game clock card.
// An active timer counts down to `finishes_at`; a paused one sits on
// `remaining`; an idle one shows the configured `duration`.
import type { HassEntity } from "./ha.js";

export interface TimerRead {
  state: string;
  // seconds left on the clock (may be negative while HA flips to idle)
  remaining: number;
  // the configured duration, in seconds
  total: number;
  // an active timer that has run out but not been reset yet
  expired: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");

// "HH:MM:SS" (HA's duration/remaining format) -> seconds. A bare number
// passes through; timers never emit anything else.
export const parseDuration = (value: unknown): number => {
  if (typeof value === "number" && Number.isFinite(value))
    return value;
  if (typeof value !== "string") return 0;
  const parts = value.split(":").map(Number);
  if (parts.some((p) => !Number.isFinite(p))) return 0;
  if (parts.length === 3)
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] ?? 0;
};

export const readTimer = (
  entity: HassEntity | null | undefined,
  now = Date.now(),
): TimerRead | null => {
  if (!entity) return null;
  const { state, attributes } = entity;
  const total = parseDuration(attributes.duration);
  let remaining: number;
  if (state === "active") {
    const finish = Date.parse(String(attributes.finishes_at ?? ""));
    remaining = Number.isFinite(finish)
      ? (finish - now) / 1000
      : total;
  } else if (state === "paused") {
    remaining = parseDuration(attributes.remaining);
  } else {
    remaining = total;
  }
  return {
    state,
    remaining,
    total,
    expired: state === "active" && remaining <= 0,
  };
};

// HH:MM:SS, the big clock format of the GM panels.
export const fmtClock = (seconds: number) => {
  const n = Math.max(0, Math.round(seconds));
  return `${pad(Math.floor(n / 3600))}:${pad(
    Math.floor((n % 3600) / 60),
  )}:${pad(n % 60)}`;
};

// M:SS, for the result dialog (elapsed play time).
export const fmtShort = (seconds: number) => {
  const n = Math.max(0, Math.round(seconds));
  return `${Math.floor(n / 60)}:${pad(n % 60)}`;
};

// Czech label for the timer state, as the GM panels show it.
export const timerStateLabel = (state: string) =>
  state === "active"
    ? "Běží"
    : state === "paused"
      ? "Pozastaveno"
      : state === "idle"
        ? "Připraveno"
        : state;
