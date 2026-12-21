FROM kumori/streamer:dev

USER root
ARG UBUNTU_MIRROR
RUN if [ -n "$UBUNTU_MIRROR" ]; then \
        sed -i -E "s#https?://(archive|security)[.]ubuntu[.]com/ubuntu/?#${UBUNTU_MIRROR%/}#g" /etc/apt/sources.list.d/ubuntu.sources; \
        else sed -i 's|http://|https://|g' /etc/apt/sources.list.d/ubuntu.sources; fi \
    && apt-get update \
    && apt-get install -y --no-install-recommends python3-venv fonts-dejavu-core \
        libasound2t64 libfontconfig1 libfreetype6 libx11-6 libxext6 libxi6 libxrender1 libxtst6 \
    && python3 -m venv /opt/minecraft-launcher \
    && /opt/minecraft-launcher/bin/pip install --no-cache-dir minecraft-launcher-lib==8.0 \
    && /opt/minecraft-launcher/bin/pip uninstall -y pip \
    && rm -rf /var/lib/apt/lists/* /usr/share/doc/* /usr/share/man/* \
    && install -d -m 0700 -o player -g player /home/player/.minecraft

COPY --chmod=0755 minecraft.py /usr/local/bin/minecraft-runtime

ENV XDG_CACHE_HOME=/home/player/.minecraft/cache \
    __GL_SHADER_DISK_CACHE_PATH=/home/player/.minecraft/cache/nvidia \
    CONTAINERZ_GAMING_MOUSE=1 \
    CONTAINERZ_TRACK_GAME_EXIT=1
CMD ["minecraft-runtime", "launch"]
