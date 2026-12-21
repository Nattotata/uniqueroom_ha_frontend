// A tiny toast queue, shared across the app. The legacy GM panels
// toasted „Zapsáno“ / „Odesláno“ and errors, while a success in the new
// UI was often just a line changing somewhere — this fills that gap.
// The `Toaster` component (rendered once in the layout) draws the queue.

export type ToastKind = "info" | "error";

export interface Toast {
  id: number;
  text: string;
  kind: ToastKind;
}

const TTL = 3000;
const MAX = 3;

let next = 0;

// The live queue; `Toaster` renders it.
export const toasts = $state<Toast[]>([]);

export const toast = (text: string, kind: ToastKind = "info") => {
  const entry: Toast = { id: ++next, text, kind };
  toasts.push(entry);
  if (toasts.length > MAX) toasts.splice(0, toasts.length - MAX);
  setTimeout(() => {
    const at = toasts.findIndex((t) => t.id === entry.id);
    if (at !== -1) toasts.splice(at, 1);
  }, TTL);
};
