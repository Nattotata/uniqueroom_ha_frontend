<script lang="ts">
  import type { Snippet } from "svelte";

  interface Props {
    title: string;
    open?: boolean;
    children: Snippet;
  }

  const { title, open = false, children }: Props = $props();

  // One look for every collapsible section, so publisher / log / diagnostics /
  // manifest read the same.
  const SUMMARY =
    "cursor-pointer text-xs font-semibold tracking-widest text-muted-foreground uppercase";
</script>

<details class="text-sm" {open}>
  <summary class={SUMMARY}>{title}</summary>
  <div class="mt-3">
    {@render children()}
  </div>
</details>
