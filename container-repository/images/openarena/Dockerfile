FROM kumori/base:dev AS software

USER root

# Keep the native game modules paired with the prepared 0.8.8 data files.
ARG OPENARENA_PACKAGE_VERSION=0.8.8+dfsg-11
RUN sed -i 's|http://|https://|g' /etc/apt/sources.list.d/ubuntu.sources \
    && apt-get update \
    && apt-get install -y --no-install-recommends openarena=${OPENARENA_PACKAGE_VERSION} \
    && install -d /opt/openarena/licenses \
    && cp -aL /usr/lib/openarena/. /opt/openarena/ \
    && for directory in /usr/share/doc/openarena*; do \
        if [ -f "$directory/copyright" ]; then \
            cp -L "$directory/copyright" "/opt/openarena/licenses/$(basename "$directory").copyright"; \
        fi; \
    done \
    && cp /usr/share/common-licenses/GPL-2 /opt/openarena/licenses/ \
    && rm -rf /var/lib/apt/lists/*

FROM kumori/streamer:dev

USER root
RUN sed -i 's|http://|https://|g' /etc/apt/sources.list.d/ubuntu.sources \
    && apt-get update \
    && apt-get install -y --no-install-recommends ioquake3 libpulse0 \
    && rm -rf /var/lib/apt/lists/* /usr/share/doc/* /usr/share/man/* \
    && install -d -m 0700 -o player -g player /home/player/.openarena

ENV XDG_CACHE_HOME=/home/player/.openarena/cache \
    __GL_SHADER_DISK_CACHE_PATH=/home/player/.openarena/cache/nvidia \
    SDL_VIDEODRIVER=x11 \
    SDL_AUDIODRIVER=pulseaudio \
    SDL_MOUSE_RELATIVE_MODE_WARP=1 \
    CONTAINERZ_GAMING_MOUSE=1 \
    CONTAINERZ_TRACK_GAME_EXIT=1

COPY --chmod=0755 start-openarena.sh /usr/local/bin/start-openarena
CMD ["start-openarena"]
