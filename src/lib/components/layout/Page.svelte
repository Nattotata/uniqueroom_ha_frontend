<script lang="ts">
  import type { Snippet } from "svelte";
  import { cn } from "#lib/utils.js";

  interface Props {
    children: Snippet;
    class?: string;
  }

  const { children, class: className }: Props = $props();
</script>

<main
  class={cn(
    "mx-auto w-full max-w-5xl flex-1 px-4 pt-6 pb-72 sm:px-6 sm:pt-10 sm:pb-96",
    className,
  )}
>
  {@render children()}
</main>
