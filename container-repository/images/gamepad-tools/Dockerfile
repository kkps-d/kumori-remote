ARG RUNTIME_IMAGE=kumori/streamer:dev
FROM kumori/base:dev AS build-tools

USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential clang-format cmake git libevdev-dev libsdl3-dev pkg-config \
    && rm -rf /var/lib/apt/lists/*
RUN curl --proto '=https' --tlsv1.2 -fsSL --retry 3 https://sh.rustup.rs -o /tmp/rustup.sh \
    && sh /tmp/rustup.sh -y --profile minimal --default-toolchain 1.100.0 --no-modify-path \
    && rm /tmp/rustup.sh
ENV PATH=/root/.cargo/bin:$PATH

FROM build-tools AS native
COPY virtual-gamepad/native /build/native
RUN cmake -S /build/native -B /build/backend -DCMAKE_BUILD_TYPE=Release \
    && cmake --build /build/backend --parallel 2 \
    && cmake --install /build/backend --prefix /usr/local

FROM native AS virtual-gamepad
WORKDIR /build/virtual-gamepad
COPY virtual-gamepad/Cargo.toml virtual-gamepad/Cargo.lock virtual-gamepad/build.rs ./
COPY virtual-gamepad/src ./src
RUN KUMORI_GAMEPAD_LIB_DIR=/usr/local/lib cargo build --locked --release

FROM build-tools AS gamepad-tester
WORKDIR /build/gamepad-tester
COPY gamepad-tester/Cargo.toml gamepad-tester/Cargo.lock ./
COPY gamepad-tester/src ./src
RUN cargo build --locked --release

FROM ${RUNTIME_IMAGE}
USER root
RUN apt-get update && apt-get install -y --no-install-recommends libevdev2 libsdl3-0 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=native /usr/local/lib/libkumori_gamepad_backend.so /usr/local/lib/
COPY --from=native /build/backend/_deps/libvirtualhid-src/LICENSES/MIT.md /usr/share/doc/libvirtualhid/copyright
COPY --from=native /build/backend/_deps/libvirtualhid-src/LICENSES/HIDMaestro-MIT.md /usr/share/doc/libvirtualhid/
COPY --from=virtual-gamepad /build/virtual-gamepad/target/release/virtual-gamepad /usr/local/bin/
COPY --from=gamepad-tester /build/gamepad-tester/target/release/gamepad-tester /usr/local/bin/
RUN ldconfig
COPY --chmod=0755 container-repository/images/gamepad-tools/start-gamepad-workload.sh /usr/local/bin/start-gamepad-workload
CMD ["start-streamer", "gamepad-tester"]
