<script lang="ts">
  import { cn } from "#lib/utils.js";
  import type { Feedback } from "#lib/topics.svelte.js";
  import Spinner from "./Spinner.svelte";

  // The one action button. A click for low-consequence actions, a
  // deliberate hold for high-consequence ones — and either way it shows
  // the intent: pending, confirmed, unconfirmed, failed. An async
  // `action` is tracked by the button itself; an MQTT command passes the
  // node's `feedback` instead (the ack is the confirmation).
  interface Props {
    label: string;
    action: () => void | Promise<void>;
    // the node's ack-driven feedback, when there is one
    feedback?: Feedback;
    hint?: string;
    // press and hold to fire (high consequence) instead of a click
    hold?: boolean;
    // idle look; defaults to destructive for a hold, neutral otherwise
    tone?: "neutral" | "destructive";
    disabled?: boolean;
    class?: string;
  }

  const {
    label,
    action,
    feedback = undefined,
    hint,
    hold = false,
    tone = hold ? "destructive" : "neutral",
    disabled = false,
    class: className,
  }: Props = $props();

  // The whole point of a hold: a deliberate press, long enough to never
  // fire on a stray tap, but short enough to feel snappy.
  const HOLD_MS = 400;
  // How long a self-reported outcome stays on screen.
  const SETTLE_MS = 1200;

  // When no external feedback is given, the button follows its own async
  // action: pending → confirmed (or unconfirmed when it throws) → idle.
  let own = $state<Feedback>("idle");
  let settle: ReturnType<typeof setTimeout> | undefined;
  const shown = $derived(feedback ?? own);
  const busy = $derived(shown === "pending");

  let holding = $state(false);
  let holdTimer: ReturnType<typeof setTimeout> | undefined;

  const run = async () => {
    if (busy || disabled) return;
    own = "pending";
    try {
      await action();
      own = "confirmed";
    } catch {
      own = "unconfirmed";
    }
    clearTimeout(settle);
    settle = setTimeout(() => (own = "idle"), SETTLE_MS);
  };

  const start = () => {
    if (busy || disabled) return;
    holding = true;
    holdTimer = setTimeout(() => {
      holding = false;
      holdTimer = undefined;
      void run();
    }, HOLD_MS);
  };

  const cancel = () => {
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = undefined;
    holding = false;
  };

  const TONE: Record<Feedback, string> = {
    idle: "",
    pending: "border-border text-muted-foreground",
    sent: "border-border text-muted-foreground",
    confirmed: "border-gold text-gold",
    unconfirmed: "border-amber-500/60 text-amber-600",
    failed: "border-destructive bg-destructive/10 text-destructive",
  };

  const IDLE = $derived(
    tone === "destructive"
      ? "border-destructive/50 text-foreground hover:bg-destructive/10"
      : "border-border text-foreground hover:border-primary hover:bg-primary/10",
  );

  const MARK: Record<Feedback, string> = {
    idle: "",
    pending: "",
    sent: "",
    confirmed: "✓",
    unconfirmed: "?",
    failed: "✕",
  };
</script>

<button
  type="button"
  title={hint}
  disabled={disabled || busy}
  aria-busy={busy}
  onpointerdown={hold ? start : undefined}
  onpointerup={hold ? cancel : undefined}
  onpointerleave={hold ? cancel : undefined}
  onpointercancel={hold ? cancel : undefined}
  onclick={hold ? undefined : run}
  oncontextmenu={(event) => hold && event.preventDefault()}
  class={cn(
    "relative overflow-hidden rounded-md border px-3 py-2 text-sm font-medium transition-colors select-none",
    TONE[shown],
    shown === "idle" ? IDLE : "",
    className,
  )}
>
  {#if hold}
    <span
      class="absolute inset-y-0 left-0 bg-destructive/25"
      style:width={holding ? "100%" : "0%"}
      style:transition-duration={holding ? `${HOLD_MS}ms` : "120ms"}
      style:transition-property="width"
    ></span>
  {/if}
  <span class="relative flex items-center justify-center gap-2">
    {label}
    {#if busy}
      <Spinner />
    {:else if MARK[shown]}
      <span class="text-xs opacity-60">{MARK[shown]}</span>
    {/if}
  </span>
</button>
