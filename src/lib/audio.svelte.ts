// One thing plays at a time.
//
// The room microphones (the audio player) and the GM's own voice message
// (the recorder's preview, or a recording in progress) would otherwise
// talk over each other. Whoever starts playing claims the focus, and the
// others pause; they can be resumed by hand.
//
// Deliberately tiny: a token, a set of listeners. Components subscribe in
// `onMount` and claim/release around their own playback.

import { SvelteSet } from "svelte/reactivity";

export type AudioOwner = "player" | "voice";

let current = $state<AudioOwner | null>(null);

const listeners = new SvelteSet<(owner: AudioOwner | null) => void>();

// The current owner; reading it is reactive.
export const audioFocus = () => current;

export const claimAudio = (owner: AudioOwner) => {
  if (current === owner) return;
  current = owner;
  for (const listener of listeners) listener(owner);
};

export const releaseAudio = (owner: AudioOwner) => {
  if (current !== owner) return;
  current = null;
  for (const listener of listeners) listener(null);
};

// Notify on every focus change; returns an unsubscribe.
export const onAudioFocus = (
  fn: (owner: AudioOwner | null) => void,
) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

// Fade a media element's volume, the way the DJ ducks the ambience under a
// voice. A later fade on the same element replaces the running one.
const fades = new WeakMap<
  HTMLMediaElement,
  ReturnType<typeof setInterval>
>();

export const fadeTo = (
  el: HTMLMediaElement | null | undefined,
  target: number,
  ms = 400,
) => {
  if (!el) return;
  const running = fades.get(el);
  if (running) clearInterval(running);
  if (ms <= 0 || Math.abs(el.volume - target) < 0.01) {
    el.volume = target;
    return;
  }
  const from = el.volume;
  const started = performance.now();
  const id = setInterval(() => {
    const t = Math.min(1, (performance.now() - started) / ms);
    el.volume = from + (target - from) * t;
    if (t >= 1) {
      clearInterval(id);
      fades.delete(el);
    }
  }, 25);
  fades.set(el, id);
};
