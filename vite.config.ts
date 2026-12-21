import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig, type Plugin } from "vite";

// Home Assistant serves the built files from config/www/ at /local/.
// `BASE_PATH=` (empty) puts the dev server at the root, so `npm run dev`
// is a plain http://localhost:5173.
const base = (process.env.BASE_PATH ?? "/local/ha-sandbox") as
  "" | `/${string}`;

// The game's MQTT namespace this build talks to, baked in like `base`.
// Defaults to `winery` for local dev; the Nix build sets VITE_GAME per node.
const game = process.env.VITE_GAME ?? "winery";

// The mock schema is game-specific and lives in the node repo, not here. The
// node repo generates the two halves and points MOCK_SCHEMA_DIR at them; this
// virtual module loads them for the dev in-browser mock (ha.mock.ts), so
// `npm run dev` pulls nothing into this repo. Without the dir the mock still
// runs, just with nothing advertised.
const emptyPuzzles = {
  schema: 2,
  game: "winery",
  available: {},
  discovery: [],
  events: {},
};
const emptyRoom = { schema: 2, games: {}, owners: {}, available: {} };

const mockSchema = (): Plugin => ({
  name: "uniqueroom-mock-schema",
  resolveId: (id) =>
    id === "virtual:mock-schema" ? "\0virtual:mock-schema" : null,
  load: (id) => {
    if (id !== "\0virtual:mock-schema") return null;
    const dir = process.env.MOCK_SCHEMA_DIR;
    const read = (name: string, fallback: unknown) => {
      if (!dir) return fallback;
      try {
        return JSON.parse(readFileSync(resolve(dir, name), "utf8"));
      } catch {
        return fallback;
      }
    };
    const value = {
      puzzles: read("mock-schema.generated.json", emptyPuzzles),
      room: read("mock-schema.room.generated.json", emptyRoom),
    };
    return `export default ${JSON.stringify(value)};`;
  },
});

export default defineConfig({
  define: {
    __GAME__: JSON.stringify(game),
  },
  plugins: [
    tailwindcss(),
    mockSchema(),
    sveltekit({
      compilerOptions: {
        // Force runes mode for the project, except for libraries.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes("node_modules")
            ? undefined
            : true,
      },
      paths: { base },
      // `strict: false` lets a route opt out of prerendering with
      // `export const prerender = false` — used only by the dev-only
      // cat-preview contact sheet, which should not ship.
      adapter: adapter({ strict: false }),
    }),
  ],
});
