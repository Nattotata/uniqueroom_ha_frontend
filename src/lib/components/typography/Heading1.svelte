<script lang="ts">
  import { cn } from "#lib/utils.js";
  import type { TextProps } from "./types.js";

  const { children, class: className }: TextProps = $props();
</script>

<h1
  class={cn(
    "font-heading text-3xl font-bold tracking-tight text-balance md:text-5xl",
    className,
  )}
>
  {@render children()}
</h1>
