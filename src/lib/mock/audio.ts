import type { Camera } from "./cameras.js";

export interface AudioSource {
  id: string;
  name: string;
  // how the aggregator produces it; not used by the UI yet
  kind: "rtsp" | "alsa" | "mock" | "camera";
  // HLS playlist URL the browser plays (static mock samples)
  hls?: string;
  // go2rtc stream name, played over HLS from the relay (audio only)
  stream?: string;
  online: boolean;
}

// Vite's base path, with a trailing slash ("/" in dev).
const base = import.meta.env.BASE_URL;

// Dev stand-ins for what the aggregator will advertise over MQTT. The
// playlists are static samples under `static/mock-hls`, so this works
// offline. Real sources are per-camera RTSP, transcoded to HLS.
export const mockAudioSources: AudioSource[] = [
  {
    id: "kocka",
    name: "Planeta koček",
    kind: "rtsp",
    hls: `${base}mock-hls/kocka/index.m3u8`,
    online: true,
  },
  {
    id: "vino",
    name: "Záhada Vinařství",
    kind: "rtsp",
    hls: `${base}mock-hls/vino/index.m3u8`,
    online: true,
  },
  {
    id: "mic",
    name: "Mikrofon místnosti",
    kind: "alsa",
    hls: `${base}mock-hls/mic/index.m3u8`,
    online: false,
  },
];

// Each camera's audio is an audio-only go2rtc stream (`<name>_audio`);
// the player resolves it to the relay's HLS endpoint at runtime, so the
// same URL works locally and through the VPS.
export const cameraAudioSources = (
  cameras: Camera[],
): AudioSource[] =>
  cameras.map((camera) => ({
    id: `camera-${camera.id}`,
    name: `Kamera – ${camera.name}`,
    kind: "camera",
    stream: camera.streams.audio,
    online: camera.online,
  }));
