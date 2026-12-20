FROM node:24-bookworm-slim AS ui-builder
WORKDIR /src/container-repository
COPY container-repository/package.json container-repository/package-lock.json ./
COPY container-repository/ui/package.json ui/package.json
COPY web/packages/ui /src/web/packages/ui
COPY web/aesthetics /src/web/aesthetics
RUN npm ci
COPY container-repository/ui ui
RUN npm run build

FROM golang:1.27.4-bookworm AS server-builder
WORKDIR /src/container-repository
COPY control-protocol/go.mod ../control-protocol/go.mod
COPY container-repository/go.mod container-repository/go.sum ./
RUN go mod download
COPY control-protocol/*.go ../control-protocol/
COPY container-repository/server server
COPY container-repository/schema schema
RUN CGO_ENABLED=0 go build -trimpath -o /repository ./server

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 1000 repository \
    && useradd --uid 1000 --gid 1000 --no-create-home repository \
    && install -d -o 1000 -g 1000 /data
COPY --from=server-builder /repository /usr/local/bin/container-repository
COPY --from=ui-builder /src/container-repository/ui/dist /app/ui
ENV REPOSITORY_UI_PATH=/app/ui
USER 1000:1000
EXPOSE 8090
HEALTHCHECK --interval=15s --timeout=3s CMD curl --fail --silent http://127.0.0.1:8090/healthz || exit 1
ENTRYPOINT ["container-repository"]
