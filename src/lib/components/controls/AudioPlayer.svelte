<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";
  import {
    Pause,
    Play,
    Square,
    Volume2,
    VolumeX,
  } from "@lucide/svelte";
  import { Button } from "#shadcn/button";
  import * as Card from "#shadcn/card";
  import { Caption, Muted } from "#components/typography";
  import {
    loadPlayer,
    MODE_LOCAL,
    MODE_RELAY,
    pickRelay,
    startRelayAuth,
    wsUrl,
    type Relay,
  } from "#lib/go2rtc.js";
  import {
    claimAudio,
    fadeTo,
    onAudioFocus,
    releaseAudio,
  } from "#lib/audio.svelte.js";

  interface Source {
    id: string;
    name: string;
    hls?: string;
    // go2rtc stream name (audio only); played over MSE like the camera
    // tiles — go2rtc's audio-only HLS is MPEG-TS that hls.js cannot parse
    stream?: string;
    online?: boolean;
  }

  interface Props {
    sources: Source[];
    // No card chrome: for embedding inside another card (CommunicationCard).
    bare?: boolean;
  }

  const { sources, bare = false }: Props = $props();

  // tighter card gutters on phones, roomier once there is width
  const PAD =
    "[--card-spacing:--spacing(4)] sm:[--card-spacing:--spacing(8)]";

  const OWNER = "player";

  let audio: HTMLAudioElement | undefined = $state();
  let player:
    | (HTMLElement & {
        src: string;
        mode: string;
        video?: HTMLVideoElement;
      })
    | undefined = $state();
  let relay = $state<Relay>({ base: "", remote: false });

  let selectedId = $state<string | null>(null);
  // a go2rtc stream (MSE component) vs a static playlist (hls.js)
  let useComponent = $state(false);
  let playing = $state(false);
  let volume = $state(0.8);
  let muted = $state(false);
  // Ducking: a voice message (or a recording) fades the room sound out
  // rather than pausing it, and it fades back when the message ends —
  // the DJ move, so a cue never has to fight the customers.
  let ducked = $state(false);
  let status = $state("Zastaveno");

  const current = $derived(
    sources.find((s) => s.id === selectedId) ?? sources[0],
  );

  // The active media element: the component's own <video> for go2rtc
  // streams, the hidden <audio> for the mock playlists.
  const media = () => (useComponent ? player?.video : audio);

  const destroy = () => {
    if (hls) {
      hls.destroy();
      hls = null;
    }
    const el = audio;
    if (el) {
      el.pause();
      el.removeAttribute("src");
      el.load();
    }
  };

  const applyVolume = (ms = 300) => {
    const el = media();
    if (!el) return;
    el.muted = muted;
    fadeTo(el, ducked ? 0 : volume, ms);
  };

  // --- the mock/static playlists (dev) still use hls.js ------------------

  type HlsModule = typeof import("hls.js");
  type HlsInstance = InstanceType<HlsModule["default"]>;
  let HlsCtor: HlsModule["default"] | null = null;
  let hls: HlsInstance | null = null;

  const loadHls = (source: Source) => {
    if (!audio || !source.hls) return;
    if (HlsCtor?.isSupported()) {
      const instance = new HlsCtor({
        liveSyncDurationCount: 4,
        maxBufferLength: 30,
      });
      instance.on(HlsCtor.Events.ERROR, (_event, data) => {
        if (data.fatal) status = "Chyba přehrávání";
      });
      instance.loadSource(source.hls);
      instance.attachMedia(audio);
      hls = instance;
    } else if (audio.canPlayType("application/vnd.apple.mpegurl")) {
      audio.src = source.hls;
    } else {
      status = "HLS není v tomto prohlížeči podporováno";
    }
  };

  // --- transport ---------------------------------------------------------

  const pause = () => {
    media()?.pause();
    playing = false;
    releaseAudio(OWNER);
    status = "Pozastaveno";
  };

  const stop = () => {
    destroy();
    releaseAudio(OWNER);
    useComponent = false;
    playing = false;
    status = "Zastaveno";
  };

  const play = async () => {
    const source = current;
    if (!source) return;
    relay = pickRelay();
    if (!relay.base) return;
    if (relay.remote) startRelayAuth();

    // Unmount first: go2rtc's onconnect() no-ops while a socket is open,
    // so a fresh <video-stream> is needed to (re)start or switch.
    stop();
    useComponent = Boolean(source.stream);
    claimAudio(OWNER);

    if (source.stream) {
      status = "Připojuji…";
      try {
        await loadPlayer(relay.base);
      } catch {
        status = "go2rtc neodpovídá";
        releaseAudio(OWNER);
        return;
      }
      playing = true;
      await tick();
      if (!player) return;
      player.mode = relay.remote ? MODE_RELAY : MODE_LOCAL;
      player.src = wsUrl(relay.base, source.stream);
      applyVolume();
      const video = player.video;
      if (video) {
        await video.play().catch(() => undefined);
      }
      status = "Přehrává se";
      return;
    }

    playing = true;
    await tick();
    if (!audio) return;
    applyVolume();
    loadHls(source);
    try {
      await audio.play();
      status = "Přehrává se";
    } catch {
      status = "Přehrávání selhalo";
    }
  };

  const pick = (event: Event) => {
    selectedId = (event.currentTarget as HTMLSelectElement).value;
    if (playing) void play();
    else status = "Zastaveno";
  };

  const setVolume = (event: Event) => {
    volume = Number((event.currentTarget as HTMLInputElement).value);
    if (muted && volume > 0) muted = false;
    applyVolume();
  };

  const toggleMute = () => {
    muted = !muted;
    applyVolume();
  };

  let offFocus: (() => void) | undefined;

  onMount(() => {
    if (audio) audio.volume = volume;
    relay = pickRelay();
    // A voice message takes over: duck the room sound under it, then
    // bring it back when the message is done.
    offFocus = onAudioFocus((owner) => {
      ducked = owner !== null && owner !== OWNER;
      applyVolume();
    });
    void import("hls.js").then((module) => {
      HlsCtor = module.default;
    });
  });

  onDestroy(() => {
    offFocus?.();
    destroy();
    releaseAudio(OWNER);
  });

  const FIELD =
    "w-full rounded-md border bg-transparent px-3 py-1.5 text-sm outline-none";
</script>

{#snippet body()}
  <label class="block space-y-1">
    <Caption as="span">Zdroj</Caption>
    <select class={FIELD} value={current?.id ?? ""} onchange={pick}>
      {#each sources as source (source.id)}
        <option value={source.id} disabled={source.online === false}>
          {source.name}{source.online === false ? " (offline)" : ""}
        </option>
      {/each}
    </select>
  </label>

  <div class="flex items-center justify-center gap-3">
    <Button
      variant="outline"
      size="icon"
      onclick={play}
      disabled={playing}
      aria-label="Přehrát"
      title="Přehrát"
    >
      <Play />
    </Button>
    <Button
      variant="outline"
      size="icon"
      onclick={stop}
      aria-label="Zastavit"
      title="Zastavit"
    >
      <Square />
    </Button>
    <Button
      variant="outline"
      size="icon"
      onclick={() => pause()}
      disabled={!playing}
      aria-label="Pozastavit"
      title="Pozastavit"
    >
      <Pause />
    </Button>
  </div>

  <div class="flex items-center gap-2">
    <Button
      variant="ghost"
      size="icon-sm"
      onclick={toggleMute}
      aria-label={muted ? "Zapnout zvuk" : "Ztlumit"}
      title={muted ? "Zapnout zvuk" : "Ztlumit"}
    >
      {#if muted}<VolumeX />{:else}<Volume2 />{/if}
    </Button>
    <Caption as="span" class="shrink-0">Hlasitost</Caption>
    <input
      type="range"
      min="0"
      max="1"
      step="0.01"
      value={volume}
      oninput={setVolume}
      class="w-full accent-primary"
      aria-label="Hlasitost"
    />
  </div>

  <Muted>{status}</Muted>

  <!-- Audio only: the box is collapsed; the component's own <video>
       carries the sound. Mounted fresh per play, like CameraTile. -->
  {#if useComponent && playing}
    <div class="h-0 overflow-hidden">
      <video-stream bind:this={player}></video-stream>
    </div>
  {/if}
  <audio bind:this={audio} preload="none"></audio>
{/snippet}

{#if bare}
  <div class="space-y-4">
    {@render body()}
  </div>
{:else}
  <Card.Root class={PAD}>
    <Card.Header>
      <Card.Title>Mikrofony ze hry</Card.Title>
      <Card.Description>
        Poslouchej zvuk z kamer a mikrofonů v místnosti.
      </Card.Description>
    </Card.Header>
    <Card.Content class="space-y-4">
      {@render body()}
    </Card.Content>
  </Card.Root>
{/if}
