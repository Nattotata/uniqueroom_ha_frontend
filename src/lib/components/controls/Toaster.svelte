<script lang="ts">
  import { fly } from "svelte/transition";
  import { toasts } from "#lib/toast.svelte.js";

  // Rendered once in the layout; the queue lives in `#lib/toast.svelte.js`.
  const TONE: Record<string, string> = {
    info: "border-border bg-popover text-popover-foreground",
    error: "border-destructive bg-popover text-destructive",
  };

  const STACK =
    "pointer-events-none fixed bottom-4 left-1/2 z-[100] flex w-max " +
    "max-w-[calc(100vw_-_2rem)] -translate-x-1/2 flex-col items-center " +
    "gap-2";
  const ITEM =
    "rounded-md border px-4 py-2 text-sm shadow-dynamic-md";
</script>

<div class={STACK} aria-live="polite">
  {#each toasts as item (item.id)}
    <div
      class="{ITEM} {TONE[item.kind]}"
      transition:fly={{ y: 8, duration: 160 }}
    >
      {item.text}
    </div>
  {/each}
</div>
