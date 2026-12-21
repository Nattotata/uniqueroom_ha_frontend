<script lang="ts">
  import { onMount, tick } from "svelte";
  import { cn } from "#lib/utils.js";
  import {
    loadPlayer,
    MODE_LOCAL,
    MODE_RELAY,
    pickRelay,
    startRelayAuth,
    wsUrl,
    type Relay,
  } from "#lib/go2rtc.js";
  import type { Camera } from "#lib/mock/cameras.js";
  import { Caption } from "#components/typography";
  import CameraPtz from "./CameraPtz.svelte";
  import ChoiceGroup from "./ChoiceGroup.svelte";

  interface Props {
    camera: Camera;
  }

  const { camera }: Props = $props();

  type Quality = "sd" | "hd";

  let relay = $state<Relay>({ base: "", remote: false });
  let player = $state<HTMLElement>();
  let quality = $state<Quality>("sd");
  let playing = $state(false);
  let status = $state("Zavřeno");

  const stream = $derived(camera.streams[quality]);

  const stop = () => {
    playing = false;
    status = "Zavřeno";
  };

  const play = async () => {
    if (!camera.online || !stream) return;
    relay = pickRelay();
    if (!relay.base) return;
    if (relay.remote) startRelayAuth();
    // Unmount first: go2rtc's onconnect() no-ops while a socket is
    // already open, so a fresh <video-stream> is required to switch
    // quality (or restart) rather than re-setting `src` in place.
    playing = false;
    status = "Připojuji…";
    await tick();
    try {
      await loadPlayer(relay.base);
    } catch {
      status = "go2rtc neodpovídá";
      return;
    }
    playing = true;
    await tick();
    const el = player as
      | (HTMLElement & {
          src: string;
          mode: string;
          video?: HTMLVideoElement;
        })
      | undefined;
    if (!el) return;
    el.mode = relay.remote ? MODE_RELAY : MODE_LOCAL;
    // Audio is the microphone component's job; tiles are always muted.
    if (el.video) el.video.muted = true;
    el.src = wsUrl(relay.base, stream);
    status = "živě";
  };

  // Opening a camera starts its stream, closing it stops — so nothing is
  // pulled until a GM asks for it, and several can be open at once.
  const onToggle = (event: Event) => {
    if ((event.currentTarget as HTMLDetailsElement).open) void play();
    else stop();
  };

  const pickQuality = (value: string) => {
    quality = value as Quality;
    if (playing) void play();
  };

  onMount(() => {
    relay = pickRelay();
  });

  const PANEL = "overflow-hidden rounded-lg border";
  const HEAD = "flex cursor-pointer items-center gap-2 px-3 py-2";
  const DOT = "size-1.5 rounded-full shrink-0";
  const CENTER =
    "flex h-full items-center justify-center text-sm text-muted-foreground";
</script>

<details class={PANEL} ontoggle={onToggle}>
  <summary class={HEAD}>
    <span class="truncate text-sm font-medium">{camera.name}</span>
    <Caption class="ml-auto flex shrink-0 items-center gap-1.5">
      <span
        class={cn(
          DOT,
          camera.online ? "bg-emerald-500" : "bg-muted-foreground",
        )}
      ></span>
      {camera.online ? (playing ? "živě" : "online") : "offline"}
    </Caption>
  </summary>

  <div class="space-y-2 border-t p-3">
    <div
      class={cn(
        "relative aspect-video overflow-hidden",
        "rounded-lg bg-black",
      )}
    >
      {#if playing}
        <video-stream bind:this={player}></video-stream>
      {:else}
        <div class={CENTER}>
          {camera.online ? status : "Kamera offline"}
        </div>
      {/if}
    </div>

    <div class="flex items-center gap-2">
      <ChoiceGroup
        options={[
          { value: "sd", label: "SD" },
          { value: "hd", label: "HD" },
        ]}
        active={quality}
        onselect={pickQuality}
      />
      <Caption class="ml-auto">{stream}</Caption>
    </div>

    <CameraPtz {camera} />
  </div>
</details>

<style>
  :global(video-stream) {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
