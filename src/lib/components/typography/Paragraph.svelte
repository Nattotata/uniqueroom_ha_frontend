<script lang="ts">
  import { cn } from "#lib/utils.js";
  import type { TextProps } from "./types.js";

  const { children, class: className }: TextProps = $props();
</script>

<p class={cn("leading-relaxed text-pretty", className)}>
  {@render children()}
</p>
