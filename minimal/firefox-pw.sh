#!/usr/bin/env bash
# Wrapper to run Playwright's downloaded Firefox on NixOS
# Provides library paths from system Nix packages

LIB_PATHS=(
  /nix/store/gwxqkkagvqcbf5ac4jm246c6mg7nbp3h-gcc-13.2.0-lib/lib
  /nix/store/wqfs0wh0wp6vdcbbck3wzk5v15qy17m7-glibc-2.40-66/lib
  /nix/store/b8z05hhv5mk77n0d93hx14fnr1yraz6h-gtk+3-3.24.51/lib
  /nix/store/ij05c25c11dissklsp3fiysb8kah7iq5-alsa-lib-1.2.15.1/lib
  /nix/store/sqipwxa26zz6dadvawhy7xb66hs7zs8v-libx11-1.8.12/lib
  /nix/store/idpbaqzxi7n7ba7wg6i0w7d82h03pdkl-libxcb-1.17.0/lib
  /nix/store/451lmaz6gc7dxjhliyywywpb4fgbwad1-libxext-1.3.6/lib
  /nix/store/ik0vjxgsd65lnmjhi55yyg13j7hpfpmd-libxrandr-1.5.4/lib
  /nix/store/gsjgrdj7b6icyz4avpriiasx5n35svvc-libxcomposite-0.4.6/lib
  /nix/store/znrqc219d44hf32c2w0wzpaa3brx5h6p-libxcursor-1.2.3/lib
  /nix/store/fmrlvfgq37azil9blxbwzrbr5f49yf4z-libxdamage-1.1.6/lib
  /nix/store/y50c31jdm3vrglp3lm2pdmnb03did3wi-libxfixes-6.0.2/lib
  /nix/store/s90425pd1aqczryqgigz6fvl5r13zssc-libxi-1.8.2/lib
  /nix/store/7zlis66qr0cap9ajw1spafrnbj1ghq5z-libxrender-0.9.12/lib
  /nix/store/3vkggl8hz76g9651mbr4svhmz1005jmk-cairo-1.18.4/lib
  /nix/store/6l6an18i0n18i1q1rq02yvkdf27p6a9h-pango-1.57.0/lib
  /nix/store/gglqszzvj84pk39z7aivj8cg825lwq71-gdk-pixbuf-2.44.4/lib
  /nix/store/ikfv93xddmds911pnd4g03j2xgm5iv5m-glib-2.86.3/lib
  /nix/store/v01azmdcxc66chw5iqfdhdga9sc731xi-freetype-2.13.3/lib
  /nix/store/zidr8vfx3znvmcrdbvz8qcd8dmm1bqc0-fontconfig-2.17.1-lib/lib
  /nix/store/2g67x04ppppa94r90i76qqcds5r85iqa-systemd-minimal-libs-258.2/lib
  /nix/store/2vwkw6pgga34r5jwgbyqmpblhprprdaj-libva-2.22.0/lib
  /nix/store/ak2qy4gvvcpd66bzc6bm772ffj2p36nv-mesa-libgbm-25.1.0/lib
  /nix/store/p2gr1bkz36kygsypgrf106s1d3697kab-libnotify-0.8.7/lib
  /nix/store/xq84qmfp2bv3crss86bd3vj078s8ff56-libxscrnsaver-1.2.5/lib
  /nix/store/xa40c2vd111axx36v5v1wrh0hdhpcbhq-cups-2.4.16-lib/lib
  /nix/store/9rkjf0kzi4gwi3qlxw6kvwdcp1zx9x3j-pciutils-3.14.0/lib
  /nix/store/7mfqsm4pp6b57116ihj4fminhzpbym2n-vulkan-loader-1.4.328.0/lib
  /nix/store/6h1c1vw6mms3fxmhbkpnm6g4bm1y495l-speech-dispatcher-0.12.1/lib
  /nix/store/0gpg1m53zhi4x1kp8b6bkff7sylf9ycd-ffmpeg-7.1.2-lib/lib
  /nix/store/m6c6mzcdzvlds090mjhzvqs25h1s75gh-krb5-1.22.1-lib/lib
  /nix/store/bzc78zhlja8kvpq2lxlh2f9y622bcpfd-libglvnd-1.7.0/lib
  /nix/store/yg2xx432yq265irljbz8ddjsjnxajfvw-libpulseaudio-17.0/lib
  /nix/store/3fa206mlfp2vnc1pq17xbhxip41db93j-libcanberra-0.30/lib
  /nix/store/rqy4zl7wbaf545m2lxmn46srp2s9zark-wayland-1.24.0/lib
  /nix/store/d8jskpw067nkwnj6y6xh2z56059l0kw0-pipewire-1.4.9/lib
  /nix/store/84p91jrj1730rc4pl891zxhjh6k4r13n-harfbuzz-12.1.0/lib
  /nix/store/q88270fb9j9r9c6cnn4npf32v64hrbcp-libepoxy-1.5.10/lib
  /nix/store/7jqg4j92w709cxdswz66xxny4405mlg8-libxkbcommon-1.11.0/lib
  /nix/store/zhl3wyfpgwhfxsjarwpac897wa2bsig8-pixman-0.46.4/lib
  /nix/store/nymigg679qmp97i3gilldx27p3ylfqy9-zlib-1.3.1/lib
  /nix/store/bdbg5dv0fw2xb86iy8pbx9z17n0yw2fb-libxau-1.0.12/lib
  /nix/store/jn8yn97sws27m7fjr7hxfhc9y39k3r8a-libxdmcp-1.1.5/lib
)

IFS=:
export LD_LIBRARY_PATH="${LIB_PATHS[*]}${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
unset IFS

exec "$HOME/.cache/ms-playwright/firefox-1509/firefox/firefox" "$@"
