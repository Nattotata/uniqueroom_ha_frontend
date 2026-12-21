// Voice messages: record in the browser, keep a per-user library in Home
// Assistant's frontend user data (works for a non-admin GM account, and
// follows the account, not the browser), and deliver to the room in base64
// chunks — `shell_command.hlasovka_cast` assembles the file, the
// `input_text` carries its name, the `input_button` makes the room play it.
//
// The entity names are the game's, announced in the room registry
// (`entities.voice`; see games/<game>.yaml in the room modules repo).
import type { Hass } from "./ha.js";

export const MAX_SECONDS = 120;
export const MAX_BYTES = 1_500_000;
// base64 characters per shell_command call; the script appends the chunks,
// so this only trades round trips against the command-line argument limit.
const CHUNK = 90_000;
const IDX_KEY = "uniqueroom_voice_idx";
const clipKey = (id: string) => `uniqueroom_voice_clip_${id}`;

export interface VoiceItem {
  id: string;
  name: string;
  dur: number;
  size: number;
  ts: number;
}

export type VoiceLibrary = Record<string, VoiceItem[]>;

export interface VoiceClip {
  b64: string;
  mime: string;
  ext: string;
}

export const fmtSeconds = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export const defaultName = () => {
  const d = new Date();
  return `Nahrávka ${d.getDate()}. ${d.getMonth() + 1}. ${d.getHours()}:${String(
    d.getMinutes(),
  ).padStart(2, "0")}`;
};

export const pickMime = () => {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return (
    candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? ""
  );
};

const extOf = (mime: string) =>
  /mp4|aac|m4a/.test(mime)
    ? "m4a"
    : /ogg|opus/.test(mime) && !/webm/.test(mime)
      ? "ogg"
      : /webm/.test(mime)
        ? "webm"
        : /mpeg|mp3/.test(mime)
          ? "mp3"
          : /wav/.test(mime)
            ? "wav"
            : "webm";

export const extFor = (mime: string) => extOf(mime);

export const mimeFor = (ext: string) =>
  (
    ({
      m4a: "audio/mp4",
      ogg: "audio/ogg",
      webm: "audio/webm",
      mp3: "audio/mpeg",
      wav: "audio/wav",
    }) as Record<string, string>
  )[ext] ?? "audio/webm";

export const blobToB64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () =>
      reject(new Error("nahrávku nelze přečíst"));
    reader.readAsDataURL(blob);
  });

export const b64ToBlob = (b64: string, mime: string) => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
};

export const newClipId = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// --- per-user storage (frontend user data) -------------------------

const callWS = async (
  hass: Hass,
  message: Record<string, unknown>,
) => {
  if (!hass.callWS) throw new Error("úložiště účtu není dostupné");
  return (await hass.callWS(message)) as { value?: unknown } | null;
};

export const loadLibrary = async (
  hass: Hass,
): Promise<VoiceLibrary> => {
  const result = await callWS(hass, {
    type: "frontend/get_user_data",
    key: IDX_KEY,
  });
  const value = result?.value;
  return value && typeof value === "object"
    ? (value as VoiceLibrary)
    : {};
};

export const saveLibrary = (hass: Hass, library: VoiceLibrary) =>
  callWS(hass, {
    type: "frontend/set_user_data",
    key: IDX_KEY,
    value: library,
  });

export const getClip = async (
  hass: Hass,
  id: string,
): Promise<VoiceClip> => {
  const result = await callWS(hass, {
    type: "frontend/get_user_data",
    key: clipKey(id),
  });
  const value = result?.value as VoiceClip | undefined;
  if (!value?.b64) throw new Error("nahrávka v knihovně chybí");
  return value;
};

export const setClip = (hass: Hass, id: string, clip: VoiceClip) =>
  callWS(hass, {
    type: "frontend/set_user_data",
    key: clipKey(id),
    value: clip,
  });

export const dropClip = (hass: Hass, id: string) =>
  callWS(hass, {
    type: "frontend/set_user_data",
    key: clipKey(id),
    value: null,
  });

// --- delivery to the room ------------------------------------------

export interface VoiceTarget {
  text: string;
  play: string;
}

// Upload `blob` to the room and start playback; returns the assembled
// file name. `onProgress` gets a "0 %"…"100 %" string for the status line.
export const deliverVoice = async (
  hass: Hass,
  target: VoiceTarget,
  blob: Blob,
  ext: string,
  game: string,
  onProgress?: (text: string) => void,
): Promise<string> => {
  const name = `hlas_${game}_${Date.now()}.${ext}`;
  const b64 = await blobToB64(blob);
  const parts = Math.max(1, Math.ceil(b64.length / CHUNK));
  for (let i = 0; i < parts; i++) {
    onProgress?.(`${Math.round((i / parts) * 100)} %`);
    await hass.callService("shell_command", "hlasovka_cast", {
      soubor: name,
      cast: i + 1,
      celkem: parts,
      b64: b64.slice(i * CHUNK, (i + 1) * CHUNK),
    });
  }
  onProgress?.("100 %");
  await hass.callService("input_text", "set_value", {
    entity_id: target.text,
    value: name,
  });
  await hass.callService("input_button", "press", {
    entity_id: target.play,
  });
  return name;
};
