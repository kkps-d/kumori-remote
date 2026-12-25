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
COPY --chmod=0755 supervise-gamepad.sh /usr/local/bin/supervise-gamepad
# The capability label requires the opt-in dispatch from the updated base image.
RUN grep -Fq 'exec /usr/local/bin/supervise-gamepad ' /usr/local/bin/entrypoint.sh \
    || { echo 'Rebuild base/display and streamer: controller supervisor hook is missing' >&2; exit 1; }
RUN ldconfig
LABEL io.kumori.virtual-gamepad="1"
