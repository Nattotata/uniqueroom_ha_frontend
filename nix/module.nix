# Wires the built frontend into Home Assistant.
#
# Home Assistant serves /config/www at /local/, so the site has to land in the
# config dir; but that dir's composition is the consumer's (it also holds the
# vendored GM panels, other dashboards, …). So this module does not touch the
# filesystem: it exposes the built site and its cache-busting version, and the
# consumer places them. HA serves /local/ with a 31-day cache, so the iframe URL
# must carry `version` (a build hash) or a browser keeps running the old bundle.
{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.services.uniqueroom-ha-frontend;
in
{
  options.services.uniqueroom-ha-frontend = {
    enable = lib.mkEnableOption "the uniqueroom escape-room frontend";

    game = lib.mkOption {
      type = lib.types.str;
      default = "winery";
      example = "pulpecen";
      description = ''
        The MQTT namespace (game) baked into the build. Every topic the UI
        derives comes from it.
      '';
    };

    basePath = lib.mkOption {
      type = lib.types.str;
      default = "/local/ha-sandbox";
      description = ''
        The URL base path the site is served from. Must match where the
        consumer places the built files under www/.
      '';
    };

    package = lib.mkOption {
      type = lib.types.package;
      readOnly = true;
      description = "The built static site (symlink it into the config dir's www).";
    };

    version = lib.mkOption {
      type = lib.types.str;
      readOnly = true;
      description = ''
        The build hash, for cache-busting the dashboard iframe URL
        (`<basePath>/index.html?v=<version>`).
      '';
    };
  };

  config = lib.mkIf cfg.enable {
    services.uniqueroom-ha-frontend.package = pkgs.callPackage ./package.nix {
      inherit (cfg) game basePath;
    };
    services.uniqueroom-ha-frontend.version = builtins.substring 0 32 (
      baseNameOf cfg.package.outPath
    );
  };
}
