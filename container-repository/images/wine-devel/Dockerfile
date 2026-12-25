# Shared 64-bit Wine-devel base for 64-bit Windows game runtimes (Witcher 3, Cyberpunk 2077).
FROM kumori/streamer:dev

USER root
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
        /opt/wine-devel/lib/wine/i386-windows \
        /opt/wine-devel/include \
        /opt/wine-devel/share/man \
        /usr/share/doc/* \
        /usr/share/man/*

COPY --chmod=0755 prepare-wine-prefix.sh /usr/local/bin/prepare-wine-prefix

ENV PATH=/opt/wine-devel/bin:$PATH \
    WINEDLLOVERRIDES="mscoree,mshtml=" \
    WINEDEBUG=fixme-all \
    CONTAINERZ_TRACK_GAME_EXIT=1
