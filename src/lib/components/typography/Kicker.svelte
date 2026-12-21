<script lang="ts">
  import { cn } from "#lib/utils.js";
  import type { TextProps } from "./types.js";

  const { children, class: className }: TextProps = $props();
</script>

<p
  class={cn(
    "text-xs font-bold tracking-widest text-primary uppercase",
    className,
  )}
>
  {@render children()}
</p>
