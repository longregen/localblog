{
  description = "Local-first blog with offline support";

  inputs = {
    nixpkgs.url = "git+ssh://gitea/mirrors/nixpkgs?shallow=1&ref=nixos-unstable";
    flake-utils.url = "git+ssh://gitea/mirrors/flake-utils";
  };

  outputs = {
    self,
    nixpkgs,
    flake-utils,
  }:
    flake-utils.lib.eachDefaultSystem (
      system: let
        pkgs = nixpkgs.legacyPackages.${system};
        packages = import ./nix/packages.nix {
          inherit pkgs;
          version = "0.2.0";
        };
      in {
        packages = {
          default = packages.localblog;
          inherit (packages) localblog denoDeps vendorDeps clientBundles;
        };
        apps = {
          default = {
            type = "app";
            program = "${packages.localblog}/bin/localblog-server";
          };

          generate-key = {
            type = "app";
            program = "${packages.localblog}/bin/localblog-generate-key";
          };

          update-deno-deps = {
            type = "app";
            program = toString (pkgs.writeShellScript "update-deno-deps" ''
              ${pkgs.gnused}/bin/sed -i 's|outputHash = "sha256-[^"]*";|outputHash = "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";|' nix/packages.nix

              BUILD_OUTPUT=$(${pkgs.nix}/bin/nix --extra-experimental-features 'nix-command flakes' build .#denoDeps --no-link 2>&1 || true)

              ACTUAL_HASH=$(echo "$BUILD_OUTPUT" | ${pkgs.gnugrep}/bin/grep -oP '(?<=got:    )sha256-[A-Za-z0-9+/=]+' || true)

              if [ -z "$ACTUAL_HASH" ]; then
                echo "ERROR: $BUILD_OUTPUT"
                exit 1
              fi

              ${pkgs.gnused}/bin/sed -i "s|outputHash = \"sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\";|outputHash = \"$ACTUAL_HASH\";|" nix/packages.nix
              echo "Successfully updated hash in nix/packages.nix to $ACTUAL_HASH"
            '');
          };
        };

        devShells.default = pkgs.mkShell {
          buildInputs = with pkgs; [
            deno
            sqlite
            playwright-driver.browsers
            nodejs_20
          ];

          shellHook = ''
            export DENO_SQLITE_PATH="${pkgs.lib.makeLibraryPath [pkgs.sqlite]}/libsqlite3${pkgs.stdenv.hostPlatform.extensions.sharedLibrary}"
            export PLAYWRIGHT_BROWSERS_PATH=${pkgs.playwright-driver.browsers}
            export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true
          '';
        };
      }
    )
    // {
      nixosModules.default = import ./nix/module.nix {inherit self;};

      # Integration tests (x86_64-linux only, as NixOS tests require Linux)
      checks.x86_64-linux.integration = import ./nix/integration-test.nix {inherit self;} {
        pkgs = nixpkgs.legacyPackages.x86_64-linux;
      };
    };
}
