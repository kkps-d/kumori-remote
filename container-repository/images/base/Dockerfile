# containerz/base: shared foundation for all images.
FROM ubuntu:26.04

ARG USERNAME=player
ARG UID=1000
ARG GID=1000

ENV LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    TZ=Etc/UTC \
    DEBIAN_FRONTEND=noninteractive \
    XDG_RUNTIME_DIR=/run/user/${UID} \
    ENABLE_SSH=0

# Keep curl for node-agent readiness probes and core runtime/network debugging tools.
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates tzdata tini \
        curl less file \
        iproute2 iputils-ping dnsutils netcat-openbsd \
        procps htop psmisc lsof strace \
    && rm -rf /var/lib/apt/lists/* /usr/share/doc/* /usr/share/man/* \
    && find /usr/share/locale -mindepth 1 -maxdepth 1 ! -name 'en*' -exec rm -rf {} + \
    && if id ubuntu >/dev/null 2>&1; then userdel -r ubuntu; fi \
    && groupadd -g ${GID} ${USERNAME} \
    && useradd -m -s /bin/bash -u ${UID} -g ${GID} ${USERNAME} \
    && install -d -m 0700 -o ${UID} -g ${GID} ${XDG_RUNTIME_DIR}

COPY --chmod=0755 entrypoint.sh /usr/local/bin/entrypoint.sh

ENV CONTAINERZ_USER=${USERNAME}
WORKDIR /home/${USERNAME}

# Entrypoint initializes XDG_RUNTIME_DIR as root, then drops to the non-root user.
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/entrypoint.sh"]
CMD ["bash"]
