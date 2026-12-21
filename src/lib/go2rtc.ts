// Shared go2rtc relay helpers. The camera tiles and the microphone
// (audio) list both pick their relay the same way: the local go2rtc
// when Home Assistant is reached locally or over the LAN, and the VPS
// relay for remote viewers — so the venue's upload only ever carries
// one upstream per watched stream.

import { getHass } from "#lib/ha.js";

export interface Relay {
  base: string;
  remote: boolean;
}

// The relay is served on the HA origin at this path (see
// raholec_vps_nixos/hammock.nix): same-origin means no CORS, and nginx puts
// the basic-auth gate in front of this path only, so HA's auth is untouched.
export const RELAY_PATH = "/go2rtc";
// Hostnames that always use the relay, regardless of protocol
// (e.g. a forwarded production host).
export const REMOTE_HOSTS: string[] = [];

// `?relay=vps|local` forces a side, for testing.
export const pickRelay = (): Relay => {
  const forced = new URLSearchParams(location.search).get("relay");
  const isRemote = REMOTE_HOSTS.some(
    (h) =>
      location.hostname === h || location.hostname.endsWith("." + h),
  );
  const remote = forced
    ? forced === "vps"
    : isRemote || location.protocol === "https:";
  return {
    remote,
    base: remote
      ? `${location.origin}${RELAY_PATH}`
      : `http://${location.hostname}:1984`,
  };
};

// --- relay auth (SSO with Home Assistant) -----------------------------------
// The relay is served on the HA origin (nginx) and authenticates each request
// against HA with the frontend's access token. We hand it over as a cookie
// scoped to /go2rtc so module imports and the WebSocket carry it too, while
// the HA API (a different path) never sees it.
const RELAY_COOKIE = "go2rtc_token";

const accessToken = (): string | undefined => {
  const hass = getHass();
  return (
    hass?.auth?.data?.access_token ??
    hass?.connection?.options?.auth?.data?.access_token
  );
};

export const syncRelayAuth = () => {
  const token = accessToken();
  if (!token) return;
  document.cookie = [
    `${RELAY_COOKIE}=${token}`,
    `path=${RELAY_PATH}`,
    "Secure",
    "SameSite=Lax",
  ].join("; ");
};

let authTimer: ReturnType<typeof setInterval> | undefined;

// HA rotates the access token (~30 min), so re-sync while the page is open.
export const startRelayAuth = () => {
  syncRelayAuth();
  if (authTimer === undefined) {
    authTimer = setInterval(syncRelayAuth, 5 * 60 * 1000);
  }
};

// MSE first: it buffers, so it rides a lossy/latency-y link (home Wi-Fi,
// tailnet) far better than WebRTC, which stalls on packet loss. WebRTC stays
// only as a fallback for browsers without MSE.
export const MODE_LOCAL = "mse,webrtc,hls,mjpeg";
export const MODE_RELAY = "mse,hls,mjpeg";

export const wsUrl = (base: string, stream: string) =>
  `${base}/api/ws?src=${stream}`;

// HLS endpoint; used by the audio player, which is built around hls.js.
export const hlsUrl = (base: string, stream: string) =>
  `${base}/api/stream.m3u8?src=${stream}`;

// Loads go2rtc's `<video-stream>` webcomponent (an ES module) once.
export const loadPlayer = (base: string) =>
  new Promise<void>((ok, no) => {
    if (customElements.get("video-stream")) return ok();
    const s = document.createElement("script");
    s.type = "module";
    s.src = `${base}/video-stream.js`;
    s.onload = () =>
      customElements.whenDefined("video-stream").then(() => ok());
    s.onerror = () => no(new Error("video-stream.js"));
    document.head.appendChild(s);
  });
