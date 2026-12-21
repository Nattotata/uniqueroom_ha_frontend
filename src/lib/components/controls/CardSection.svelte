<script lang="ts">
  import type { Snippet } from "svelte";
  import { Heading3 } from "#components/typography";

  interface Props {
    title: string;
    children: Snippet;
  }

  const { title, children }: Props = $props();

  const SECTION = "space-y-3 border-t pt-5 first:border-0 first:pt-0";
</script>

<section class={SECTION}>
  <Heading3>{title}</Heading3>
  {@render children()}
</section>
