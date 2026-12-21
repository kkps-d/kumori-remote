FROM kumori/streamer:dev

USER root
# HoloCure.exe is 64-bit (x86_64), so drop the 32-bit Windows PE Wine DLL tree.
RUN apt-get update \
    && apt-get install -y --no-install-recommends wine wine64 fonts-wine \
    && rm -rf /var/lib/apt/lists/* \
        /usr/lib/x86_64-linux-gnu/wine/i386-windows \
        /usr/share/doc/* \
        /usr/share/man/* \
    && install -d -m 0700 -o player -g player /home/player/.wine-holocure

ENV WINEPREFIX=/home/player/.wine-holocure \
    WINEDLLOVERRIDES="mscoree,mshtml=" \
    WINEDEBUG=fixme-all \
    XDG_CACHE_HOME=/home/player/.wine-holocure/cache \
    __GL_SHADER_DISK_CACHE_PATH=/home/player/.wine-holocure/cache/nvidia \
    CONTAINERZ_STREAM_CURSOR=game-drawn \
    CONTAINERZ_TRACK_GAME_EXIT=1

COPY --chmod=0755 start-holocure.sh /usr/local/bin/start-holocure
CMD ["start-holocure"]
