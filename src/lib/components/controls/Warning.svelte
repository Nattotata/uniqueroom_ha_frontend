<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    children: Snippet;
  }

  const { children }: Props = $props();

  const BOX =
    "flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300";
</script>

<p class={BOX}>
  <span aria-hidden="true">⚠</span>
  <span>{@render children()}</span>
</p>
