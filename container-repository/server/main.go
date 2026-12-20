package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

func environment(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

func readSecret(name string) (string, error) {
	file := os.Getenv(name)
	if file == "" {
		return "", fmt.Errorf("%s must name a secret file", name)
	}
	data, err := os.ReadFile(file)
	if err != nil {
		return "", fmt.Errorf("read %s: %w", name, err)
	}
	value := strings.TrimSpace(string(data))
	if value == "" {
		return "", fmt.Errorf("%s must not be empty", name)
	}
	return value, nil
}

func run() error {
	if len(os.Args) > 1 && (os.Args[1] == "migrate-catalog" || os.Args[1] == "migrate-node-state") {
		return migrationCommand(os.Args[1:])
	}
	password, err := readSecret("REPOSITORY_ADMIN_PASSWORD_FILE")
	if err != nil {
		return err
	}
	token, err := readSecret("REPOSITORY_CATALOG_TOKEN_FILE")
	if err != nil {
		return err
	}
	config := Config{
		ListenAddress: environment("REPOSITORY_LISTEN_ADDRESS", ":8090"),
		StorageRoot:   environment("REPOSITORY_STORAGE_ROOT", "/data"),
		UIPath:        environment("REPOSITORY_UI_PATH", "ui/dist"),
		AdminPassword: password, CatalogToken: token,
		NFSHost:   environment("REPOSITORY_NFS_HOST", "127.0.0.1"),
		NFSExport: environment("REPOSITORY_NFS_EXPORT", "/"),
		NFSPort:   environment("REPOSITORY_NFS_PORT", "2049"),
		LANSubnet: environment("REPOSITORY_LAN_SUBNET", "127.0.0.1/32"),
	}
	storageLock, err := lockStorage(config.StorageRoot)
	if err != nil {
		return err
	}
	defer storageLock.Close()
	store, err := openStore(config.StorageRoot)
	if err != nil {
		return err
	}
	server := &http.Server{Addr: config.ListenAddress, Handler: newApp(store, config).handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 90 * time.Second, MaxHeaderBytes: 32 << 10}
	stopped, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	go func() {
		<-stopped.Done()
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(ctx)
	}()
	slog.Info("repository listening", "address", config.ListenAddress)
	err = server.ListenAndServe()
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func main() {
	if err := run(); err != nil {
		slog.Error("repository stopped", "error", err)
		os.Exit(1)
	}
}
