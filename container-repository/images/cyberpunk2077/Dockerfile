FROM kumori/streamer:dev AS runtime
USER root
# Keep the Wine runtime used by the verified external installation.
ARG WINE_VERSION=11.23~resolute-1
ARG UBUNTU_MIRROR
RUN curl -fsSL https://dl.winehq.org/wine-builds/winehq.key -o /usr/share/keyrings/winehq.asc \
    && printf '%s\n' 'deb [arch=amd64 signed-by=/usr/share/keyrings/winehq.asc] https://dl.winehq.org/wine-builds/ubuntu/ resolute main' \
        > /etc/apt/sources.list.d/winehq.list \
    && if [ -n "$UBUNTU_MIRROR" ]; then \
        sed -i -E "s#https?://(archive|security)[.]ubuntu[.]com/ubuntu/?#${UBUNTU_MIRROR%/}#g" /etc/apt/sources.list.d/ubuntu.sources; \
        else sed -i 's|http://|https://|g' /etc/apt/sources.list.d/ubuntu.sources; fi \
    && apt-get update \
    && apt-get install -y --no-install-recommends "wine-devel=${WINE_VERSION}" fonts-wine \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -m 0700 -o player -g player /home/player/.wine-cyberpunk2077
ENV PATH=/opt/wine-devel/bin:$PATH \
    WINEPREFIX=/home/player/.wine-cyberpunk2077 \
    WINEDLLOVERRIDES="mscoree,mshtml=" \
    WINEDEBUG=fixme-all \
    CONTAINERZ_TRACK_GAME_EXIT=1

FROM runtime AS dxvk
# Pin the Vulkan 1.3 release supported by both development-host GPUs.
RUN curl -fL --retry 3 -o /tmp/dxvk.tar.gz \
        https://github.com/doitsujin/dxvk/releases/download/v2.6.2/dxvk-2.6.2.tar.gz \
    && echo '17761876556afd55736cb895d184f5a1c55d43350f1b1e3b129f8d28706d7992  /tmp/dxvk.tar.gz' | sha256sum -c - \
    && tar -xzf /tmp/dxvk.tar.gz -C /opt \
    && rm /tmp/dxvk.tar.gz

FROM runtime AS vkd3d
RUN curl -fL --retry 3 -o /tmp/vkd3d.tar.zst \
        https://github.com/HansKristian-Work/vkd3d-proton/releases/download/v3.1/vkd3d-proton-3.1.tar.zst \
    && echo 'b85ea8219b71093a3924913dd7aae6172333dc0c069983ed510816d67f02120b  /tmp/vkd3d.tar.zst' | sha256sum -c - \
    && tar --zstd -xf /tmp/vkd3d.tar.zst -C /opt \
    && rm /tmp/vkd3d.tar.zst

# This target contains Wine, the streamer, native DLLs, and the clean profile.
# Mount an exported installed game directory at /opt/cyberpunk2077 at play time.
FROM runtime AS game-runtime
COPY --chown=player:player profile/ /usr/share/containerz/cyberpunk2077-profile/
COPY --from=dxvk /opt/dxvk-2.6.2/x64/dxgi.dll /usr/share/containerz/cyberpunk2077-dlls/
COPY --from=vkd3d /opt/vkd3d-proton-3.1/x64/d3d12.dll /opt/vkd3d-proton-3.1/x64/d3d12core.dll /usr/share/containerz/cyberpunk2077-dlls/
COPY --chmod=0755 start-cyberpunk2077.sh /usr/local/bin/start-cyberpunk2077
ENV WINEDLLOVERRIDES="mscoree,mshtml=;dxgi,d3d12,d3d12core=n,b" \
    VKD3D_SHADER_CACHE_PATH=/home/player/.wine-cyberpunk2077/cache/vkd3d \
    XDG_CACHE_HOME=/home/player/.wine-cyberpunk2077/cache \
    __GL_SHADER_DISK_CACHE_PATH=/home/player/.wine-cyberpunk2077/cache/nvidia
CMD ["start-cyberpunk2077"]

