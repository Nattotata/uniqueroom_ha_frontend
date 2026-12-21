// The game (MQTT namespace) this build was made for: `winery`, `pulpecen`, ….
// Baked at build time from VITE_GAME (see vite.config.ts); `winery` for local
// dev. Every topic in the app is derived from this.
export const GAME: string = __GAME__;
