import type { Snippet } from "svelte";

export interface TextProps {
  children: Snippet;
  class?: string;
  // Render as a different tag (e.g. `span` inside a label). Defaults to the
  // component's natural element.
  as?: string;
}
