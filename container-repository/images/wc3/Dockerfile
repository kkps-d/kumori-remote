FROM kumori/streamer:dev AS runtime

USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends wine wine64 fonts-wine \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -m 0700 -o player -g player /home/player/.wine-wc3

ENV WINEPREFIX=/home/player/.wine-wc3 \
    WINEDLLOVERRIDES="mscoree,mshtml=" \
    WINEDEBUG=fixme-all \
    XDG_CACHE_HOME=/home/player/.wine-wc3/cache \
    __GL_SHADER_DISK_CACHE_PATH=/home/player/.wine-wc3/cache/nvidia \
    CONTAINERZ_STREAM_CURSOR=game-drawn \
    CONTAINERZ_TRACK_GAME_EXIT=1

COPY --chmod=0755 start-wc3.sh /usr/local/bin/start-wc3
CMD ["start-wc3"]

FROM runtime AS test
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 xdotool imagemagick \
    && rm -rf /var/lib/apt/lists/*

FROM runtime AS final
