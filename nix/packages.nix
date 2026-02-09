{
  pkgs,
  version,
}: let
  src = pkgs.lib.cleanSourceWith {
    src = ../.;
    filter = path: type: let
      baseName = baseNameOf path;
      relPath = pkgs.lib.removePrefix (toString ../. + "/") (toString path);
    in
      (type == "directory" && builtins.elem baseName ["shared" "server" "client" "scripts" "api"])
      || (type == "regular" && builtins.elem baseName ["deno.json"])
      || (pkgs.lib.hasPrefix "shared/" relPath)
      || (pkgs.lib.hasPrefix "server/" relPath)
      || (pkgs.lib.hasPrefix "client/" relPath)
      || (pkgs.lib.hasPrefix "scripts/" relPath)
      || (pkgs.lib.hasPrefix "api/" relPath);
  };

  sqlite3Js = pkgs.fetchurl {
    url = "https://unpkg.com/@sqlite.org/sqlite-wasm@3.51.1-build1/sqlite-wasm/jswasm/sqlite3.js";
    hash = "sha256-GvDdL9aI8IOUy2q0rL88V7pTEzMt11pmv9sFafx8pa8=";
  };

  sqlite3Wasm = pkgs.fetchurl {
    url = "https://unpkg.com/@sqlite.org/sqlite-wasm@3.51.1-build1/sqlite-wasm/jswasm/sqlite3.wasm";
    hash = "sha256-yp+5vuLpLui/IQmGWGu7DNOe3nhJxrxKz0SBXQBQbHU=";
  };

  sqlite3OpfsProxy = pkgs.fetchurl {
    url = "https://unpkg.com/@sqlite.org/sqlite-wasm@3.51.1-build1/sqlite-wasm/jswasm/sqlite3-opfs-async-proxy.js";
    sha256 = "sha256-z1ivWmOE2B3JWP15M751F9ZSHlGRjGKb4mhrZxPWVt0=";
  };

  htmx = pkgs.fetchurl {
    url = "https://unpkg.com/htmx.org@1.9.10";
    sha256 = "17k69vcfp64gx3va36s204cxd8390kzpy85i90vab5qqfifczgdk";
  };

  markdownIt = pkgs.fetchurl {
    url = "https://cdnjs.cloudflare.com/ajax/libs/markdown-it/13.0.2/markdown-it.min.js";
    sha256 = "sha256-gZ3xe0BdCJplNiHWTKrm6AGZydPy34jJKZqFIf+7hIw=";
  };

  monacoEditor = pkgs.fetchzip {
    url = "https://registry.npmjs.org/monaco-editor/-/monaco-editor-0.45.0.tgz";
    sha256 = "sha256-+++vUEtfoIUhJzLPnSBMqIHAbfyvSrCr4hddch5347Q=";
    stripRoot = false;
  };

  emojiIcon = pkgs.fetchurl {
    url = "https://raw.githubusercontent.com/twitter/twemoji/master/assets/svg/1f4dd.svg";
    sha256 = "sha256-LaFx3rkNpYPcMrIAz/7gU1wANi3+Rfs7yN9+j1jpguY=";
  };

  icon192 =
    pkgs.runCommand "icon-192.png" {
      buildInputs = [pkgs.imagemagick];
    } ''
      ${pkgs.imagemagick}/bin/convert -background none -resize 192x192 ${emojiIcon} $out
    '';

  icon512 =
    pkgs.runCommand "icon-512.png" {
      buildInputs = [pkgs.imagemagick];
    } ''
      ${pkgs.imagemagick}/bin/convert -background none -resize 512x512 ${emojiIcon} $out
    '';

  favicon =
    pkgs.runCommand "favicon.ico" {
      buildInputs = [pkgs.imagemagick];
    } ''
      ${pkgs.imagemagick}/bin/convert -background none -resize 32x32 ${emojiIcon} $out
    '';

  sqlitePath = "${pkgs.lib.makeLibraryPath [pkgs.sqlite]}/libsqlite3${pkgs.stdenv.hostPlatform.extensions.sharedLibrary}";

  denoDeps = pkgs.stdenv.mkDerivation {
    name = "localblog-deno-deps";
    inherit src;
    buildInputs = [pkgs.deno];

    buildPhase = ''
      export DENO_DIR=$out HOME=$TMPDIR
      ${pkgs.deno}/bin/deno cache \
        scripts/generate-key.ts \
        server/main.ts \
        client/main.ts \
        client/db-worker.ts \
        client/sw.ts
    '';

    installPhase = "echo 'Deno dependencies cached'";

    outputHashMode = "recursive";
    outputHashAlgo = "sha256";
    outputHash = "sha256-XZABaIFr2ub01fICU7Ed59AM24S2qIhephUKcljXc3c=";
  };

  vendorDeps = pkgs.runCommand "localblog-vendor" {} ''
    mkdir -p $out
    cp ${sqlite3Js} $out/sqlite3.js
    cp ${sqlite3Wasm} $out/sqlite3.wasm
    cp ${sqlite3OpfsProxy} $out/sqlite3-opfs-async-proxy.js
    cp ${htmx} $out/htmx.js
    cp ${markdownIt} $out/markdown-it.min.js
  '';

  clientBundles = pkgs.stdenv.mkDerivation {
    name = "localblog-client-bundles";
    src = ../.;
    buildInputs = [pkgs.esbuild pkgs.deno];

    buildPhase = ''
      export DENO_DIR=$TMPDIR/deno HOME=$TMPDIR
      mkdir -p $DENO_DIR
      cp -r ${denoDeps}/* $DENO_DIR/ 2>/dev/null || true
      chmod -R u+w $DENO_DIR 2>/dev/null || true

      echo "Type checking client code..."
      ${pkgs.deno}/bin/deno check --no-lock client/main.ts
      ${pkgs.deno}/bin/deno check --no-lock client/db-worker.ts
      ${pkgs.deno}/bin/deno check --no-lock client/sw.ts

      echo "Bundling client code..."
      ${pkgs.esbuild}/bin/esbuild client/main.ts \
        --bundle \
        --format=esm \
        --target=es2020 \
        --sourcemap=external \
        --outfile=main.js

      ${pkgs.esbuild}/bin/esbuild client/db-worker.ts \
        --bundle \
        --format=iife \
        --target=es2020 \
        --sourcemap=external \
        --outfile=db-worker.js

      ${pkgs.esbuild}/bin/esbuild client/sw.ts \
        --bundle \
        --format=iife \
        --target=es2020 \
        --sourcemap=external \
        --outfile=sw.js
    '';

    installPhase = ''
      mkdir -p $out
      cp main.js db-worker.js sw.js $out/
      cp main.js.map db-worker.js.map sw.js.map $out/ 2>/dev/null || true
    '';
  };
in {
  inherit vendorDeps denoDeps clientBundles;

  localblog = pkgs.stdenv.mkDerivation {
    pname = "localblog";
    inherit version src;
    buildInputs = [pkgs.deno pkgs.sqlite];

    buildPhase = ''
      export DENO_DIR=$TMPDIR/deno HOME=$TMPDIR
      mkdir -p $DENO_DIR
      cp -r ${denoDeps}/* $DENO_DIR/ 2>/dev/null || true
      chmod -R u+w $DENO_DIR 2>/dev/null || true

      echo "Type checking server code..."
      ${pkgs.deno}/bin/deno check server/main.ts
      ${pkgs.deno}/bin/deno check scripts/generate-key.ts
    '';

    installPhase = ''
            mkdir -p $out/{bin,share/localblog/client/vendor,share/localblog/client/styles}
            cp -r api shared server client scripts deno.json $out/share/localblog/
            cp ${clientBundles}/* $out/share/localblog/client/
            cp ${vendorDeps}/* $out/share/localblog/client/vendor/
            cp -r ${monacoEditor}/package/min $out/share/localblog/client/vendor/monaco-editor
            cp client/manifest.json $out/share/localblog/client/
            cp ${icon192} $out/share/localblog/client/icon-192.png
            cp ${icon512} $out/share/localblog/client/icon-512.png
            cp ${favicon} $out/share/localblog/client/favicon.ico

            cd $out/share/localblog
            ${pkgs.sqlite}/bin/sqlite3 blog.sqlite < shared/schema.sql

            cat > $out/bin/localblog-server << EOF
      #!/bin/sh
      WORK_DIR="\$(pwd)"
      export DENO_DIR="\''${XDG_CACHE_HOME:-\$HOME/.cache}/localblog-deno"
      if [ ! -d "\$DENO_DIR/remote" ]; then
        mkdir -p "\$DENO_DIR"
        cp -r ${denoDeps}/* "\$DENO_DIR/" 2>/dev/null || true
        chmod -R u+w "\$DENO_DIR" 2>/dev/null || true
      fi
      export DENO_SQLITE_PATH=${sqlitePath}
      export LOCALBLOG_DB_PATH="\$WORK_DIR/blog.sqlite"
      cd $out/share/localblog
      exec ${pkgs.deno}/bin/deno run --no-lock --cached-only --allow-net --allow-read=$out/share/localblog --allow-read=${denoDeps} --allow-read="\$WORK_DIR" --allow-write="\$WORK_DIR/blog.sqlite" --allow-env --allow-ffi server/main.ts "\$@"
      EOF
            chmod +x $out/bin/localblog-server

            cat > $out/bin/localblog-generate-key << EOF
      #!/bin/sh
      export DENO_DIR="\''${XDG_CACHE_HOME:-\$HOME/.cache}/localblog-deno"
      if [ ! -d "\$DENO_DIR/remote" ]; then
        mkdir -p "\$DENO_DIR"
        cp -r ${denoDeps}/* "\$DENO_DIR/" 2>/dev/null || true
        chmod -R u+w "\$DENO_DIR" 2>/dev/null || true
      fi
      cd $out/share/localblog
      exec ${pkgs.deno}/bin/deno run --no-lock --cached-only --allow-read=$out/share/localblog --allow-read=${denoDeps} scripts/generate-key.ts "\$@"
      EOF
            chmod +x $out/bin/localblog-generate-key
    '';

    meta = with pkgs.lib; {
      description = "Local-first blog with offline support";
      license = licenses.mit;
      platforms = platforms.unix;
    };
  };
}
