<script lang="ts">
  import { cn } from "#lib/utils.js";
  import type { TextProps } from "./types.js";

  // Micro text: field labels, counts, badges. Not for prose — that is `Muted`.
  const {
    children,
    class: className,
    as = "span",
  }: TextProps = $props();
</script>

<svelte:element
  this={as}
  class={cn("text-xs text-muted-foreground", className)}
>
  {@render children()}
</svelte:element>
