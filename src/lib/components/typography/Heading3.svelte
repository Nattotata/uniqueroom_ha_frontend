<script lang="ts">
  import { cn } from "#lib/utils.js";
  import type { TextProps } from "./types.js";

  const { children, class: className }: TextProps = $props();
</script>

<h3
  class={cn(
    "font-heading text-base font-semibold tracking-tight",
    className,
  )}
>
  {@render children()}
</h3>
