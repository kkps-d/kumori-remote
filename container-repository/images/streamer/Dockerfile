ARG DISPLAY_IMAGE=kumori/display:dev
FROM kumori/base:dev AS builder

USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential cmake git libevdev-dev pkg-config libgstreamer1.0-dev \
        libgstreamer-plugins-base1.0-dev libgstreamer-plugins-bad1.0-dev \
    && rm -rf /var/lib/apt/lists/*

# The agent's Cargo.lock includes crates that require Rust newer than Ubuntu's 1.93.
RUN curl --proto '=https' --tlsv1.2 -fsSL --retry 3 https://sh.rustup.rs -o /tmp/rustup.sh \
    && sh /tmp/rustup.sh -y --profile minimal --default-toolchain 1.100.0 --no-modify-path \
    && rm /tmp/rustup.sh
ENV PATH=/root/.cargo/bin:$PATH

WORKDIR /build/agent
COPY --from=streamer Cargo.toml Cargo.lock ./
COPY --from=streamer src ./src
RUN cargo build --locked --release && strip /build/agent/target/release/streamer-agent

FROM builder AS controller
WORKDIR /build/virtual-gamepad
COPY --from=virtual-gamepad native ./native
RUN cmake -S native -B /build/backend -DCMAKE_BUILD_TYPE=Release \
    && cmake --build /build/backend --parallel 2 \
    && cmake --install /build/backend --prefix /usr/local
COPY --from=virtual-gamepad Cargo.toml Cargo.lock build.rs ./
COPY --from=virtual-gamepad src ./src
RUN KUMORI_GAMEPAD_LIB_DIR=/usr/local/lib cargo build --locked --release \
    && strip target/release/virtual-gamepad

FROM builder AS sdl
ARG SDL_SOURCE_VERSION=3.4.2+ds-1ubuntu1
WORKDIR /build/sdl-source
RUN printf '%s\n' 'deb-src http://archive.ubuntu.com/ubuntu/ resolute main universe' \
        > /etc/apt/sources.list.d/sdl-source.list \
    && apt-get update \
    && apt-get source "libsdl3=${SDL_SOURCE_VERSION}" \
    && apt-get build-dep -y --no-install-recommends --arch-only "libsdl3=${SDL_SOURCE_VERSION}" \
    && rm -rf /var/lib/apt/lists/*
COPY patches/sdl-mapped-trigger-baseline.patch /build/
RUN cd libsdl3-*/ \
    && patch --batch --fuzz=0 -p1 < /build/sdl-mapped-trigger-baseline.patch \
    && cmake -S . -B /build/sdl -DCMAKE_BUILD_TYPE=Release \
        -DSDL_SHARED=ON -DSDL_STATIC=OFF -DSDL_TESTS=OFF -DSDL_TEST_LIBRARY=OFF \
        -DSDL_EXAMPLES=OFF -DSDL_INSTALL_DOCS=OFF -DSDL_RPATH=OFF \
        -DSDL_JACK=OFF -DSDL_OSS=OFF -DSDL_PIPEWIRE=ON -DSDL_PIPEWIRE_SHARED=ON \
    && cmake --build /build/sdl --parallel 6 \
    && for backend in SDL_AUDIO_DRIVER_PIPEWIRE SDL_AUDIO_DRIVER_PULSEAUDIO SDL_VIDEO_DRIVER_X11 SDL_VIDEO_DRIVER_WAYLAND SDL_JOYSTICK_HIDAPI; do \
        grep -qx "#define $backend 1" /build/sdl/include-config-release/build_config/SDL_build_config.h || exit 1; \
    done \
    && install -d /build/sdl-runtime/lib \
    && install -m 0755 /build/sdl/libSDL3.so.0.* /build/sdl-runtime/lib/ \
    && strip /build/sdl-runtime/lib/libSDL3.so.0.* \
    && ldconfig -n /build/sdl-runtime/lib \
    && cp LICENSE.txt /build/sdl-runtime/LICENSE.txt

FROM ${DISPLAY_IMAGE}

USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
        gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad \
        gstreamer1.0-nice gstreamer1.0-pipewire \
        gstreamer1.0-tools gstreamer1.0-gl libevdev2 libei1 pipewire-pulse \
    && rm -rf /var/lib/apt/lists/* /usr/share/doc/* /usr/share/man/*

COPY --from=builder /build/agent/target/release/streamer-agent /usr/local/bin/streamer-agent
COPY streamer-agent.toml /etc/containerz/streamer-agent.toml
COPY game-audio.conf /etc/pipewire/pipewire-pulse.conf.d/90-containerz.conf
COPY --chmod=0755 start-streamer.sh /usr/local/bin/start-streamer

ENV ENABLE_SSH=0 DISPLAY_AUDIO=1
CMD ["start-streamer"]

COPY --from=controller /build/virtual-gamepad/target/release/virtual-gamepad /usr/local/bin/
COPY --from=controller /usr/local/lib/libkumori_gamepad_backend.so /usr/local/lib/
COPY --from=controller /build/backend/_deps/libvirtualhid-src/LICENSES/MIT.md /usr/share/doc/libvirtualhid/copyright
COPY --from=controller /build/backend/_deps/libvirtualhid-src/LICENSES/HIDMaestro-MIT.md /usr/share/doc/libvirtualhid/
# Preserve SDL's mapped trigger baselines on the first trigger press.
RUN rm -rf /opt/kumori-sdl/lib && rm -f /usr/local/lib/libSDL3.so*
COPY --from=sdl /build/sdl-runtime/lib/ /opt/kumori-sdl/lib/
COPY --from=sdl /build/sdl-runtime/LICENSE.txt /usr/share/doc/kumori-sdl/LICENSE.txt
COPY --chmod=0755 supervise-gamepad.sh /usr/local/bin/supervise-gamepad
# The capability label requires the opt-in dispatch from the updated base image.
RUN grep -Fq 'exec /usr/local/bin/supervise-gamepad ' /usr/local/bin/entrypoint.sh \
    || { echo 'Rebuild base/display and streamer: controller supervisor hook is missing' >&2; exit 1; }
RUN printf '%s\n' /opt/kumori-sdl/lib > /etc/ld.so.conf.d/00-kumori-sdl.conf && ldconfig
LABEL io.kumori.virtual-gamepad="1"
