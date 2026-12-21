<script lang="ts">
  import { cn } from "#lib/utils.js";
  import type { TextProps } from "./types.js";

  const { children, class: className }: TextProps = $props();
</script>

<h2
  class={cn(
    "font-heading text-xl tracking-tight text-balance md:text-2xl",
    className,
  )}
>
  {@render children()}
</h2>
