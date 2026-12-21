{
  description = "uniqueroom escape-room GM frontend (embedded in Home Assistant)";

  # A leaf flake: it imports nothing. Consumers (the MQTT node repo and the
  # escape-room HA repo) import it and pass their game namespace.
  inputs.nixpkgs.url = "github:nixos/nixpkgs/nixos-26.05";

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
      ];
      # The build is a static site, so it is architecture-independent; both
      # systems are offered so a consumer on either can build it.
      forAllSystems = nixpkgs.lib.genAttrs systems;

      # `mkUi` is the real interface: a consumer has `pkgs` and a `game`, and
      # gets the built site back. `packages.<system>.default` is the same with
      # the defaults, for a plain `nix build`.
      mkUi =
        pkgs:
        {
          game ? "winery",
          basePath ? "/local/ha-sandbox",
        }:
        pkgs.callPackage ./nix/package.nix { inherit game basePath; };
    in
    {
      lib.mkUi = mkUi;

      packages = forAllSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          default = mkUi pkgs { };
        }
      );

      # So `nix flake check` (and CI) proves the site still builds.
      checks = forAllSystems (system: {
        build = self.packages.${system}.default;
      });

      formatter = forAllSystems (system: nixpkgs.legacyPackages.${system}."nixfmt-rfc-style");

      devShells = forAllSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          default = pkgs.mkShell {
            packages = [
              pkgs.nodejs
              pkgs.just
              pkgs."nixfmt-rfc-style"
            ];
          };
        }
      );

      # Wires the site into `services.home-assistant`: it exposes the built
      # package and its cache-busting version for the consumer to symlink and
      # reference. See nix/module.nix.
      nixosModules.default = ./nix/module.nix;
    };
}
