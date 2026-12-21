<script lang="ts">
  import { onMount } from "svelte";
  import { Minus, Pause, Play, Plus, Square } from "@lucide/svelte";
  import { Button } from "#shadcn/button";
  import { Input } from "#shadcn/input";
  import { Muted } from "#components/typography";
  import { getHassInstance } from "#lib/hass.svelte.js";
  import { fmtClock, parseDuration, readTimer } from "#lib/timer.js";
  import {
    asTimer,
    type GameEntities,
    type GameTimer,
  } from "#lib/topics.js";
  import RecordsDialog from "./RecordsDialog.svelte";

  interface Props {
    // the game clock, announced in the room registry (a timer.* entity,
    // optionally with the game's real length in minutes)
    clock: string | GameTimer;
    // result-recording API; the button hides when the game has none
    records?: GameEntities["records"];
  }

  const { clock, records }: Props = $props();

  // The transport is the game clock, nothing else: play/pause/stop are
  // the familiar icons, the nudges say their minutes, and the free-form
  // set has the unit once, next to its input.
  const MAX_SET = 300;

  const entity = $derived(asTimer(clock).entity);
  // The game's real length. HA's `timer.change` refuses to add past a
  // run's duration, so the timer entity itself is created generously long
  // (games/<game>.yaml says how long the game actually is); a game is
  // started at this length by moving *down* from the configured one,
  // which leaves every upward nudge room to grow.
  const gameSeconds = $derived((asTimer(clock).minutes ?? 0) * 60);

  const hass = $derived(getHassInstance());

  // A local tick keeps the countdown moving between the state updates
  // (the `hass` object arrives at most once a second).
  let now = $state(Date.now());
  onMount(() => {
    if (timer) display = shown;
    const id = setInterval(() => {
      now = Date.now();
      // A roll stuck on a throttled tab is settled from here, so the
      // clock never keeps a stale number.
      if (
        animating &&
        performance.now() - rollStarted > ROLL_MS + 100
      ) {
        settle();
      }
      // The clock follows the truth unless a roll is being drawn.
      if (!animating) display = shown;
      // The entity reporting anything different means the poll caught up
      // with a pending nudge; the optimistic offset is no longer needed.
      if (nudge && stamp !== nudgeFrom) {
        nudge = 0;
        nudgeFrom = "";
      }
    }, 500);
    return () => {
      clearInterval(id);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  });

  const timer = $derived(readTimer(hass?.states[entity], now));
  const running = $derived(timer?.state === "active");
  const idle = $derived(!timer || timer.state === "idle");
  const paused = $derived(timer?.state === "paused");

  // A nudge is shown immediately: HA reports the change only on the next
  // poll (up to a second), so the displayed time adds the requested delta
  // until the entity's own report moves. The offset only counts while the
  // entity still reports what it did when the nudge was made — once the
  // report moves, that time already includes the change, and adding the
  // offset again would double-subtract (the old 15/10/15 dip).
  let nudge = $state(0);
  let nudgeFrom = "";
  let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
  const stamp = $derived(
    [
      hass?.states[entity]?.state ?? "",
      hass?.states[entity]?.attributes.finishes_at ?? "",
      hass?.states[entity]?.attributes.remaining ?? "",
    ].join("|"),
  );
  const nudgeActive = $derived(nudge !== 0 && stamp === nudgeFrom);
  const offset = $derived(nudgeActive ? nudge : 0);
  const pushNudge = (seconds: number) => {
    // The entity has moved since the last nudge: that offset is stale.
    if (stamp !== nudgeFrom) nudge = 0;
    if (!nudge) nudgeFrom = stamp;
    nudge += Math.round(seconds);
    clearTimeout(nudgeTimer);
    nudgeTimer = setTimeout(() => {
      nudge = 0;
      nudgeFrom = "";
    }, 3000);
  };
  // The truthful target: the entity's time plus a still-valid nudge. An
  // idle timer has no remaining of its own, so it shows the game's length.
  const shown = $derived(
    timer
      ? (idle && gameSeconds ? gameSeconds : timer.remaining) + offset
      : 0,
  );

  // The clock rolls to the new value instead of jumping, so a click is
  // legible on its own. `display` is what is drawn; it eases toward
  // `shown` after a click, and follows it directly otherwise. The roll is
  // bounded by wall-clock time (a backgrounded tab throttles
  // requestAnimationFrame to a crawl), so it can never leave a stale
  // number on screen.
  const ROLL_MS = 700;
  let display = $state<number | null>(null);
  let animating = false;
  let frame: number | undefined;
  let rollStarted = 0;
  const settle = () => {
    animating = false;
    frame = undefined;
    display = shown;
  };
  const roll = () => {
    if (display === null) display = shown;
    if (animating) return; // a live loop already follows `shown`
    animating = true;
    rollStarted = performance.now();
    const step = () => {
      frame = undefined;
      if (!animating) return;
      const diff = shown - (display ?? shown);
      if (
        Math.abs(diff) < 0.5 ||
        performance.now() - rollStarted > ROLL_MS
      ) {
        settle();
        return;
      }
      display = (display ?? shown) + diff * 0.22;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };

  // „Odesílám…“ after a transport press, until the entity reports the
  // expected state — the state only moves on the next poll, so there is
  // a real gap. Anything pressed meanwhile is a double-tap.
  let expect = $state<string | null>(null);
  let expectTimer: ReturnType<typeof setTimeout> | undefined;
  const awaiting = (state: string) => {
    expect = state;
    clearTimeout(expectTimer);
    expectTimer = setTimeout(() => (expect = null), 4000);
  };
  const pending = $derived(
    expect !== null && timer?.state !== expect,
  );

  const call = (service: string, data?: Record<string, unknown>) =>
    hass
      ? hass
          .callService("timer", service, {
            entity_id: entity,
            ...data,
          })
          .catch(() => undefined)
      : Promise.resolve();

  // The run's duration is the ceiling: `timer.change` may subtract freely
  // but refuses to add past it, so every move is clamped here. The timer
  // entity is created generously long (see games/<game>.yaml), which is
  // what leaves nudges room to grow.
  const ceiling = $derived(
    parseDuration(hass?.states[entity]?.attributes.duration) ||
      MAX_SET * 60,
  );

  // Start (or restart) the timer at `seconds`, keeping the full duration
  // as headroom: start at the ceiling, then move down to the target —
  // subtracting is always allowed. Used from idle and from paused (the
  // caller pauses again).
  const startAt = (seconds: number) => {
    const target = Math.min(
      ceiling,
      Math.max(1, Math.round(seconds)),
    );
    if (target === ceiling)
      return call("start", { duration: target });
    return call("start", { duration: ceiling }).then(() =>
      call("change", { duration: target - ceiling }),
    );
  };

  const play = () => {
    if (!timer || running) return;
    awaiting("active");
    // A paused timer resumes with what was left; an idle one starts the
    // game at its announced length.
    if (paused) void call("start");
    else void startAt(gameSeconds || ceiling);
  };
  const pause = () => {
    if (!running) return;
    awaiting("paused");
    void call("pause");
  };
  const stop = () => {
    if (idle) return;
    awaiting("idle");
    void call("cancel");
  };

  // A click must register on a phone, without shouting: the pressed
  // button keeps a quick tint, and the clock turns brand gold while its
  // time changes — colour only, no size pop. Both fade via the base
  // transition, so the cue lasts a beat past the tap itself.
  const TINT_MS = 300;
  const FLASH_MS = 500;
  let pulse = $state<string | null>(null);
  let pulseTimer: ReturnType<typeof setTimeout> | undefined;
  let clockPulse = $state(false);
  let clockTimer: ReturnType<typeof setTimeout> | undefined;
  const pulseButton = (key: string) => {
    pulse = key;
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => (pulse = null), TINT_MS);
  };
  const pulseClock = () => {
    clockPulse = true;
    clearTimeout(clockTimer);
    clockTimer = setTimeout(() => (clockPulse = false), FLASH_MS);
  };

  // A step is a nudge: show it at once (and roll to it), then move the
  // entity. Running timers take the delta with `timer.change` (clamped to
  // the run's duration); a paused one is started at the target and paused
  // right back.
  const adjust = (minutes: number) => {
    const delta = minutes * 60;
    if (!running && !paused) return;
    pulseButton(`step:${minutes}`);
    pulseClock();
    const target = Math.min(
      ceiling,
      Math.max(1, Math.round(shown) + delta),
    );
    // A repeat of the same tap computes no change (the shown time already
    // includes the nudge), so it is inert — a double-delivered tap can
    // never move the timer twice.
    const change = target - Math.round(shown);
    if (!change) return;
    pushNudge(change);
    roll();
    if (running) {
      void call("change", { duration: change });
    } else {
      awaiting("paused");
      void startAt(target).then(() => call("pause"));
    }
  };
  const adjustHint = (step: number) =>
    !running && !paused
      ? "Zastavenou časomíru měnit nelze"
      : `${step > 0 ? "Přidat" : "Ubrat"} ${Math.abs(step)} min`;

  // Set-to-X always makes the remaining time X, whatever the state — the
  // same path as a nudge, with the delta it works out to. The numeric
  // input arrives as a string through the shared Input wrapper, and an
  // empty field must not set anything.
  let setMinutes = $state<number | string | undefined>(undefined);
  const setTo = () => {
    const raw = Number(setMinutes);
    if (!timer || !Number.isFinite(raw) || raw < 1) return;
    const seconds = Math.min(MAX_SET, Math.round(raw)) * 60;
    const target = Math.min(ceiling, Math.max(1, seconds));
    // As with a nudge, a repeat computes no change and does nothing.
    const change = Math.round(target - Math.max(0, shown));
    pulseButton("set");
    pulseClock();
    if (!change) return;
    pushNudge(change);
    roll();
    if (running) {
      awaiting("active");
      void call("change", { duration: change });
    } else if (paused) {
      awaiting("paused");
      void startAt(target).then(() => call("pause"));
    } else {
      awaiting("active");
      void startAt(target);
    }
  };

  // „končí v HH:MM“ — what the GM actually schedules the round against.
  // The clock hitting zero is an edge case (groups are helped through).
  const endsAt = $derived.by(() => {
    if (!running) return null;
    const at = Date.parse(
      String(hass?.states[entity]?.attributes.finishes_at ?? ""),
    );
    if (!Number.isFinite(at)) return null;
    return new Date(at + offset * 1000).toLocaleTimeString("cs-CZ", {
      hour: "2-digit",
      minute: "2-digit",
    });
  });

  // The clock speaks for itself while it runs; only a state that is not
  // obvious from the clock (paused, expired, missing) gets a word.
  const note = $derived(
    [
      pending
        ? "Odesílám…"
        : !timer
          ? `Chybí entita ${entity}`
          : timer.expired
            ? "Vypršel"
            : paused
              ? "Pozastaveno"
              : "",
      endsAt ? `končí v ${endsAt}` : "",
    ]
      .filter(Boolean)
      .join(" · "),
  );

  const CLOCK =
    "font-mono text-4xl font-semibold tabular-nums transition-all " +
    "duration-300 sm:text-5xl";
  // the tint a clicked button keeps for a beat
  const FLASH = "border-primary bg-primary/15 text-primary";
  const CLOCK_ROW =
    "flex flex-wrap items-center justify-between gap-x-6 gap-y-3";
  const playLabel = $derived(paused ? "Pokračovat" : "Spustit");
</script>

<div class="space-y-4">
  <div class={CLOCK_ROW}>
    <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <span
        class={clockPulse ? `${CLOCK} text-gold` : CLOCK}
        class:text-destructive={timer?.expired && !clockPulse}
      >
        {timer ? fmtClock(display ?? shown) : "--:--:--"}
      </span>
      {#if note}
        <Muted>{note}</Muted>
      {/if}
    </div>
    {#if records}
      <RecordsDialog {records} remaining={timer?.remaining ?? null} />
    {/if}
  </div>

  <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
    <span
      class="flex w-full items-center justify-center gap-3 sm:w-auto"
    >
      <Button
        size="icon-lg"
        onclick={play}
        disabled={!timer || running || pending}
        aria-label={playLabel}
        title={playLabel}
      >
        <Play />
      </Button>
      <Button
        size="icon-lg"
        variant="outline"
        onclick={pause}
        disabled={!running || pending}
        aria-label="Pauza"
        title="Pauza"
      >
        <Pause />
      </Button>
      <Button
        size="icon-lg"
        variant="destructive"
        onclick={stop}
        disabled={idle}
        aria-label="Stop"
        title={idle ? "Časomíra už stojí" : "Zastavit časomíru"}
      >
        <Square />
      </Button>
    </span>
    <span
      class="flex w-full items-center justify-center gap-3 sm:w-auto"
    >
      {#each [1, -1] as step (step)}
        <Button
          size="lg"
          variant="outline"
          class="gap-1 {pulse === `step:${step}` ? FLASH : ''}"
          onclick={() => adjust(step)}
          disabled={!running && !paused}
          title={adjustHint(step)}
          aria-label={`${step > 0 ? "Přidat" : "Ubrat"} ${Math.abs(step)} min`}
        >
          {#if step > 0}<Plus />{:else}<Minus />{/if}
          {Math.abs(step)}
        </Button>
      {/each}
    </span>
    <span
      class="flex w-full items-center justify-center gap-3 sm:w-auto"
    >
      {#each [5, -5] as step (step)}
        <Button
          size="lg"
          variant="outline"
          class="gap-1 {pulse === `step:${step}` ? FLASH : ''}"
          onclick={() => adjust(step)}
          disabled={!running && !paused}
          title={adjustHint(step)}
          aria-label={`${step > 0 ? "Přidat" : "Ubrat"} ${Math.abs(step)} min`}
        >
          {#if step > 0}<Plus />{:else}<Minus />{/if}
          {Math.abs(step)}
        </Button>
      {/each}
    </span>
    <span
      class="flex w-full items-center justify-center gap-3 sm:w-auto"
    >
      <Input
        type="number"
        min="1"
        max={MAX_SET}
        class="w-20 text-center"
        aria-label="Nastavit minuty"
        bind:value={setMinutes}
      />
      <Muted as="span">minut</Muted>
      <Button
        size="lg"
        variant="outline"
        class={pulse === "set" ? FLASH : ""}
        onclick={setTo}
        disabled={!timer}
        title="Nastavit zbývající čas"
      >
        Set
      </Button>
    </span>
  </div>
</div>
