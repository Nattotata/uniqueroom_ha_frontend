<script lang="ts">
  import { cn } from "#lib/utils.js";
  import type { TextProps } from "./types.js";

  // Secondary prose: the one size for descriptive text, so a card
  // description, a section hint and a status line read the same.
  const {
    children,
    class: className,
    as = "p",
  }: TextProps = $props();
</script>

<svelte:element
  this={as}
  class={cn("text-sm text-muted-foreground", className)}
>
  {@render children()}
</svelte:element>
