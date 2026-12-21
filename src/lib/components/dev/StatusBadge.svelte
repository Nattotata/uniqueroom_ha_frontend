<script lang="ts">
  import { cn } from "#lib/utils.js";

  interface Props {
    state: string;
    // availability: a node is reachable (online/offline/unknown) — quiet,
    // a dot and a word. lifecycle: where a puzzle sits in its run
    // (READY/IN_PROGRESS/FINISHED) — loud, a filled pill. They must not read
    // as the same badge.
    variant?: "availability" | "lifecycle";
    // payload did not match its advertised schema (drift)
    invalid?: boolean;
    title?: string;
    class?: string;
  }

  const {
    state,
    variant = "availability",
    invalid = false,
    title,
    class: className,
  }: Props = $props();

  // Lookups, not switches. Availability reads as a presence light.
  const DOT: Record<string, string> = {
    online: "bg-emerald-500",
    offline: "bg-destructive",
    unknown: "bg-muted-foreground/50",
  };

  const avTone = $derived(
    invalid
      ? "text-destructive"
      : state.toLowerCase() === "online"
        ? "text-emerald-600 dark:text-emerald-400"
        : state.toLowerCase() === "offline"
          ? "text-destructive"
          : "text-muted-foreground",
  );

  // Lifecycle reads as a run stage: filled, uppercase, a colour per stage.
  const LIFE: Record<string, string> = {
    ready: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    in_progress: "bg-amber-500/20 text-amber-700 dark:text-amber-300",
    finished: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
    setup: "bg-gold/15 text-gold",
    not_ready: "bg-destructive/15 text-destructive",
  };

  const lifeTone = $derived(
    invalid
      ? "bg-destructive/15 text-destructive"
      : (LIFE[state.toLowerCase()] ??
          "bg-muted text-muted-foreground"),
  );
</script>

{#if variant === "lifecycle"}
  <span
    {title}
    class={cn(
      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold tracking-wide uppercase",
      lifeTone,
      className,
    )}
  >
    {#if invalid}⚠{/if}
    {state}
  </span>
{:else}
  <span
    {title}
    class={cn(
      "inline-flex items-center gap-1.5 text-xs font-medium lowercase",
      avTone,
      className,
    )}
  >
    <i
      class={cn(
        "size-2 shrink-0 rounded-full",
        invalid
          ? "bg-destructive"
          : (DOT[state.toLowerCase()] ?? "bg-muted-foreground/50"),
      )}
    ></i>
    {#if invalid}⚠{/if}
    {state}
  </span>
{/if}
