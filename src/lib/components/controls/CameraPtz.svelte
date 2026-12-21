<script lang="ts">
  import {
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
  } from "@lucide/svelte";
  import { getHassInstance } from "#lib/hass.svelte.js";
  import { createPtzQueue } from "#lib/ptz.svelte.js";
  import { cn } from "#lib/utils.js";
  import { Muted } from "#components/typography";
  import fishUrl from "#lib/assets/fish.svg";
  import type { Camera } from "#lib/mock/cameras.js";
  import Cat from "./Cat.svelte";
  import Nudge from "./Nudge.svelte";

  interface Props {
    camera: Camera;
  }

  const { camera }: Props = $props();

  const hass = $derived(getHassInstance());
  const enabled = $derived(camera.ptz !== false);
  const ptz = createPtzQueue(
    () => hass,
    () => camera.id,
  );

  // Step = how far one nudge rotates the camera, in degrees. This is the
  // yaw/pitch offset sent to the service — nothing to do with a head-tilt.
  let step = $state(15);
  const STEPS = [5, 15, 30, 45];

  // Feeding: drop a fish, recenter the cat, let it eat. 0 idle, 1 falling,
  // 2 eating (fish gone, cat dips and licks).
  let fish = $state(0);
  // Hovering a movement button makes the cat put its tongue out — only the
  // D-pad, so it reads as "the cat is about to move". A short grace on leave
  // means sliding between arrows doesn't flick the tongue in and out.
  let lick = $state(false);
  let lickTimer: ReturnType<typeof setTimeout> | undefined;
  const hover = (on: boolean) => {
    if (lickTimer) {
      clearTimeout(lickTimer);
      lickTimer = undefined;
    }
    if (on) lick = true;
    else lickTimer = setTimeout(() => (lick = false), 120);
  };

  let timers: ReturnType<typeof setTimeout>[] = [];

  const feed = () => {
    ptz.recenter();
    timers.forEach(clearTimeout);
    fish = 1;
    timers = [
      setTimeout(() => (fish = 2), 480),
      setTimeout(() => (fish = 0), 1300),
    ];
  };
</script>

{#if enabled}
  {@const p = ptz}
  <!-- Three blocks — pad, cat, step — that wrap, not squeeze. -->
  <div class="flex flex-wrap items-start gap-x-6 gap-y-4">
    <div class="grid shrink-0 grid-cols-3 gap-1">
      <span></span>
      <!-- Tapo's y+ is up: move_up sends +degrees. -->
      <Nudge
        label="Nahoru"
        blocked={p.blocked.up}
        onhover={hover}
        onstep={() => p.move(0, step)}
      >
        <ArrowUp class="size-4" />
      </Nudge>
      <span></span>

      <Nudge
        label="Vlevo"
        blocked={p.blocked.left}
        onhover={hover}
        onstep={() => p.move(-step, 0)}
      >
        <ArrowLeft class="size-4" />
      </Nudge>
      <span></span>
      <Nudge
        label="Vpravo"
        blocked={p.blocked.right}
        onhover={hover}
        onstep={() => p.move(step, 0)}
      >
        <ArrowRight class="size-4" />
      </Nudge>

      <span></span>
      <Nudge
        label="Dolů"
        blocked={p.blocked.down}
        onhover={hover}
        onstep={() => p.move(0, -step)}
      >
        <ArrowDown class="size-4" />
      </Nudge>
      <span></span>
    </div>

    <!-- The cat looks where we are pushing: the intent, not
         the camera. The fish is the treat way to recenter;
         the badge is the queue. -->
    <div class="flex shrink-0 flex-col items-center gap-2">
      <Muted as="span">Vycentrovat</Muted>
      <button
        type="button"
        title="Nakrmit a vycentrovat kočku"
        aria-label="Nakrmit a vycentrovat kočku"
        onclick={feed}
        class="p-1 transition hover:scale-110 active:scale-90"
      >
        <img src={fishUrl} alt="" class="size-6" />
      </button>

      <div class="relative">
        <Cat
          pan={p.pan}
          tilt={p.tilt}
          busy={p.busy}
          eating={fish === 2}
          tongue={lick}
          class="size-20"
        />
        {#if p.pending > 0}
          <span
            class={cn(
              "absolute -top-1.5 -right-1.5 flex min-w-6 items-center",
              "justify-center rounded-full bg-primary px-1.5 py-0.5",
              "text-xs font-semibold text-primary-foreground",
            )}
          >
            {p.pending}
          </span>
        {/if}
        {#if fish === 1}
          <span class="fish absolute top-0 left-1/2">
            <img src={fishUrl} alt="" class="size-6" />
          </span>
        {/if}
      </div>

      {#if p.error}
        <span
          class={cn(
            "max-w-44 text-center text-sm leading-tight",
            "text-destructive",
          )}
        >
          {p.error}
        </span>
      {/if}
    </div>

    <div class="flex shrink-0 flex-col gap-1.5">
      <Muted as="span">Velikost pohybu</Muted>
      <div
        class="inline-flex self-start rounded-md border p-0.5"
        role="radiogroup"
      >
        {#each STEPS as value (value)}
          {@const on = step === value}
          <button
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`${value} stupňů na krok`}
            title={`${value}° na krok`}
            onclick={() => (step = value)}
            class={cn(
              "rounded px-2.5 py-1.5 text-sm font-medium",
              on
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted",
            )}
          >
            {value}°
          </button>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  /* The fish falls from the button down into the cat's mouth. */
  @keyframes fish-drop {
    from {
      transform: translate(-50%, -30px) rotate(-25deg);
      opacity: 0;
    }
    25% {
      opacity: 1;
    }
    to {
      transform: translate(-50%, 30px) rotate(15deg);
      opacity: 1;
    }
  }

  .fish {
    /* Swift, but with a pronounced ease-out so it settles rather than
       stopping dead (and never linear). */
    animation: fish-drop 0.5s cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }
</style>
