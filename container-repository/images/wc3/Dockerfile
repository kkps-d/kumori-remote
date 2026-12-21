FROM ubuntu:26.04 AS warkey-build
RUN apt-get update && apt-get install -y --no-install-recommends gcc-mingw-w64-i686 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY mod/ ./mod/
RUN i686-w64-mingw32-gcc -std=c11 -Os -Wall -Wextra -Werror -shared -static-libgcc \
    -o containerz-warkey.mix mod/warkey.c -lopengl32 -lgdi32 -lversion \
    && i686-w64-mingw32-gcc -std=c11 -Os -Wall -Wextra -Werror \
    -o settings-test.exe mod/tests/settings-test.c -lopengl32 -lgdi32 -lversion

FROM kumori/streamer:dev AS runtime

USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends wine wine64 fonts-wine python3-pil smpq \
    && rm -rf /var/lib/apt/lists/* /usr/share/doc/* /usr/share/man/* \
    && install -d -m 0700 -o player -g player /home/player/.wine-wc3

ENV WINEPREFIX=/home/player/.wine-wc3 \
    WINEDLLOVERRIDES="mscoree,mshtml=" \
    WINEDEBUG=fixme-all \
    XDG_CACHE_HOME=/home/player/.wine-wc3/cache \
    __GL_SHADER_DISK_CACHE_PATH=/home/player/.wine-wc3/cache/nvidia \
    CONTAINERZ_STREAM_CURSOR=game-drawn \
    CONTAINERZ_TRACK_GAME_EXIT=1 \
    WC3_WARKEY=1

COPY --from=warkey-build /build/containerz-warkey.mix /usr/local/lib/wc3/containerz-warkey.mix
COPY --chmod=0755 mod/prepare-skin.py /usr/local/lib/wc3/prepare-skin
COPY --chmod=0755 start-wc3.sh /usr/local/bin/start-wc3
CMD ["start-wc3"]

FROM runtime AS test
COPY --from=warkey-build /build/settings-test.exe /tests/settings-test.exe
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 xdotool imagemagick \
    && rm -rf /var/lib/apt/lists/*

FROM runtime AS final
