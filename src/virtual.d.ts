// Ambient types for virtual modules provided by vite.config.ts.
//
// This file must stay a script (no top-level import/export): inside a module,
// `declare module "…"` is module augmentation and fails for a module that does
// not exist on disk.

// The two generated mock-schema halves, served at dev time from MOCK_SCHEMA_DIR
// (see the `mockSchema` plugin in vite.config.ts).
declare module "virtual:mock-schema" {
  import type {
    PuzzleSchema,
    RoomSchema,
  } from "./lib/mock/mock-schema.js";
  const value: { puzzles: PuzzleSchema; room: RoomSchema };
  export default value;
}
