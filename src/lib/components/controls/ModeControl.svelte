<script lang="ts">
  import type { TopicDoc } from "#lib/topics.js";
  import { Muted } from "#components/typography";
  import { dispatch, feedbackFor } from "#lib/topics.svelte.js";
  import { cn } from "#lib/utils.js";
  import ToggleSwitch from "./ToggleSwitch.svelte";

  interface Props {
    // Absent when the module does not advertise a mode command yet: the
    // switch is then shown, disabled, so the gap is obvious.
    doc?: TopicDoc;
    active?: string | null;
  }

  const { doc, active = null }: Props = $props();

  // The switch is "manual mode", so on = manual, off = automatic. The
  // label never changes with state, only the on/off does.
  const isManual = $derived(active === "MANUAL");
  const target = $derived(isManual ? "AUTO" : "MANUAL");

  // published is not happened: while the node has not reported the new
  // state yet the command reads "pending", so the switch can show the
  // requested side as "sending…" instead of flipping to a false state.
  const feedback = $derived(doc ? feedbackFor(doc, target) : "idle");
  const pending = $derived(feedback === "pending");
  const failed = $derived(
    feedback === "unconfirmed" || feedback === "failed",
  );
  const shownManual = $derived(pending ? !isManual : isManual);

  const commit = (next: boolean) => {
    if (!doc || pending) return;
    dispatch(doc, next ? "MANUAL" : "AUTO");
  };
</script>

<!-- The main switch: drop a puzzle to manual and drive it by hand,
     while watching the players. -->
<section
  class={cn(
    "flex flex-col gap-3 rounded-lg border-2 px-4 py-3 transition-colors sm:flex-row sm:items-center sm:justify-between",
    !doc
      ? "border-border bg-muted/20"
      : failed
        ? "border-destructive bg-destructive/5"
        : pending
          ? "border-ring ring-2 ring-ring/40"
          : isManual
            ? "border-gold bg-gold/10"
            : "border-border bg-muted/40",
  )}
>
  <div class="min-w-0 space-y-0.5">
    <div class="text-base font-semibold">Manuální režim</div>
    <Muted>
      {!doc
        ? "Modul přepnutí režimu zatím nepodporuje."
        : failed
          ? "Změna nebyla potvrzena. Zkus to znovu."
          : pending
            ? "Odesílám… čekám na potvrzení modulu."
            : isManual
              ? "Zapnuto: puzzle ignoruje vnější vstupy, ovládej ho manuálně."
              : "Vypnuto: puzzle běží automaticky."}
    </Muted>
  </div>
  <div class="flex items-center justify-between gap-3 sm:shrink-0">
    <span class="text-right">
      <span
        class={cn(
          "block text-sm font-medium",
          failed
            ? "text-destructive"
            : pending
              ? "text-muted-foreground"
              : isManual
                ? "text-foreground"
                : "text-muted-foreground",
        )}
      >
        {!doc
          ? "Nedostupné"
          : failed
            ? "Nepotvrzeno"
            : pending
              ? "Odesílám…"
              : isManual
                ? "Zapnuto"
                : "Vypnuto"}
      </span>
    </span>
    <ToggleSwitch
      on={shownManual}
      {pending}
      disabled={!doc || pending}
      size="2xl"
      label="Manuální režim (táhni pro přepnutí)"
      oncommit={commit}
    />
  </div>
</section>
