# The static site, built for Home Assistant.
#
# adapter-static (see ../vite.config.ts) emits ./build with the base path baked
# in; it is dropped into <config>/www and served at /local/... . This file lives
# in ./nix within the flake, so `src` is the repo root.
{
  buildNpmPackage,
  # Derives the dependency tree straight from package-lock.json, so there is no
  # npmDepsHash to refresh by hand after a dependency bump.
  importNpmLock,
  # The game (MQTT namespace) baked into the bundle (VITE_GAME); see
  # ../src/lib/game.ts. The node's `game` is threaded in by the consumer.
  game ? "winery",
  # The URL base path the site is served from (BASE_PATH); see ../vite.config.ts.
  basePath ? "/local/ha-sandbox",
}:
buildNpmPackage rec {
  pname = "uniqueroom-ha-frontend";
  version = "0.0.1";

  # The flake only copies tracked files, so node_modules, build and .svelte-kit
  # never leak into the derivation.
  src = ../.;

  # Both are read by vite.config.ts at build time.
  VITE_GAME = game;
  BASE_PATH = basePath;

  # Reads the lockfile's own integrity hashes, so bumping a dependency needs no
  # hash update here. importNpmLock rewrites the lock's `resolved` fields to
  # store paths, so it must use its own npmConfigHook (the stock one diffs the
  # lockfiles and rejects that rewrite).
  npmDeps = importNpmLock { npmRoot = src; };
  npmConfigHook = importNpmLock.npmConfigHook;

  npmBuildScript = "build";

  # adapter-static writes the site to ./build; publish that as the derivation
  # output instead of the default node-module install layout.
  installPhase = ''
    runHook preInstall
    mkdir -p $out
    cp -r build/. $out/
    runHook postInstall
  '';
}
