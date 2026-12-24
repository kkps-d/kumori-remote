FROM alpine:3.23
RUN apk add --no-cache iproute2 nftables
COPY --chmod=0755 configure.sh /usr/local/bin/configure-lobby-network
ENTRYPOINT ["/usr/local/bin/configure-lobby-network"]
