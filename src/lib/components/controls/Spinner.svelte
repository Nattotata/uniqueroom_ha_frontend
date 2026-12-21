<script lang="ts">
  import { LoaderCircle } from "@lucide/svelte";
  import { cn } from "#lib/utils.js";

  interface Props {
    class?: string;
  }

  const { class: className }: Props = $props();
</script>

<LoaderCircle
  class={cn("size-3.5 shrink-0 animate-spin", className)}
  aria-hidden="true"
/>
