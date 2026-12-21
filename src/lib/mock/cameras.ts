export interface Camera {
  id: string;
  name: string;
  // go2rtc stream names (see go2rtc.nix in the repo root):
  // sd = substream, hd = mainstream, audio = audio only.
  streams: { sd: string; hd: string; audio: string };
  online: boolean;
  // Pan/tilt. Mirrors `ptz` in the node's cameras.yaml: default true, set
  // false to hide the pad for a camera without a motor.
  ptz?: boolean;
}

// Dev stand-ins. In production this is the game's camera list,
// discovered over MQTT (or read from `hass.states` as `camera.*`
// entities). Only the home Tapo is really present; the others are
// offline placeholders that show how the grid handles several cameras.
export const mockCameras: Camera[] = [
  {
    id: "tapo",
    name: "Pulpecen (Tapo)",
    streams: {
      sd: "tapo_sd",
      hd: "tapo_hd",
      audio: "tapo_audio",
    },
    online: true,
  },
  {
    id: "vino-vstup",
    name: "Vinařství – vstup",
    streams: {
      sd: "vino_vstup_sd",
      hd: "vino_vstup_hd",
      audio: "vino_vstup_audio",
    },
    online: false,
  },
  {
    id: "vino-zadu",
    name: "Vinařství – vzadu",
    streams: {
      sd: "vino_zadu_sd",
      hd: "vino_zadu_hd",
      audio: "vino_zadu_audio",
    },
    online: false,
  },
];
