{ self }: { config, lib, pkgs, ... }:

with lib;

let
  cfg = config.services.localblog;
  localblog = self.packages.${pkgs.stdenv.hostPlatform.system}.localblog;
in
{
  options.services.localblog = {
    enable = mkEnableOption "localblog service";

    port = mkOption {
      type = types.port;
      default = 8000;
      description = "Port to listen on";
    };

    dataDir = mkOption {
      type = types.path;
      default = "/var/lib/localblog";
      description = "Directory for blog data";
    };

    user = mkOption {
      type = types.str;
      default = "localblog";
      description = "User to run the service as";
    };

    group = mkOption {
      type = types.str;
      default = "localblog";
      description = "Group to run the service as";
    };

    adminPublicKey = mkOption {
      type = types.nullOr types.str;
      default = null;
      description = ''
        Base64-encoded admin public key (JWK format).
        Generate with: nix run .#generate-key
        If null, admin features will not work.
      '';
    };
  };

  config = mkIf cfg.enable {
    users.users.${cfg.user} = {
      isSystemUser = true;
      group = cfg.group;
      home = cfg.dataDir;
      createHome = true;
    };

    users.groups.${cfg.group} = {};

    systemd.services.localblog = {
      description = "Local-first blog server";
      wantedBy = [ "multi-user.target" ];
      after = [ "network.target" ];

      environment = {
        PORT = toString cfg.port;
      } // optionalAttrs (cfg.adminPublicKey != null) {
        LOCALBLOG_ADMIN_JWK = cfg.adminPublicKey;
      };

      serviceConfig = {
        Type = "simple";
        User = cfg.user;
        Group = cfg.group;
        WorkingDirectory = cfg.dataDir;
        ExecStart = "${localblog}/bin/localblog-server";
        Restart = "on-failure";
        RestartSec = 10;

        NoNewPrivileges = true;
        PrivateTmp = true;
        ProtectSystem = "strict";
        ProtectHome = true;
        ReadWritePaths = cfg.dataDir;
        ProtectKernelTunables = true;
        ProtectKernelModules = true;
        ProtectControlGroups = true;
      };
    };

    networking.firewall.allowedTCPPorts = [ cfg.port ];
  };
}
