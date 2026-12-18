package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"github.com/kkps-d/kumori-remote/front-desk/internal/server"
	"github.com/kkps-d/kumori-remote/front-desk/internal/sqlstore"
	"io"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

func run() error {
	flags := flag.NewFlagSet("front-desk", flag.ContinueOnError)
	configPath := flags.String("config", "", "private JSON configuration file")
	username := flags.String("username", "", "bootstrap administrator username")
	passwordPath := flags.String("password-file", "", "private bootstrap password file")
	if len(os.Args) < 2 {
		return fmt.Errorf("use front-desk serve or bootstrap-admin --config PATH")
	}
	operation := os.Args[1]
	if operation != "serve" && operation != "bootstrap-admin" {
		return fmt.Errorf("unknown command")
	}
	if err := flags.Parse(os.Args[2:]); err != nil {
		return err
	}
	if *configPath == "" || flags.NArg() != 0 {
		return fmt.Errorf("--config is required")
	}
	file, err := os.Open(*configPath)
	if err != nil {
		return err
	}
	defer file.Close()
	decoder := json.NewDecoder(file)
	decoder.DisallowUnknownFields()
	var config server.Config
	if err := decoder.Decode(&config); err != nil {
		if strings.Contains(err.Error(), `unknown field "local_viewer_origin"`) {
			return fmt.Errorf("remove obsolete local_viewer_origin from config; use Open stream in front desk")
		}
		return err
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return fmt.Errorf("configuration must contain one JSON object")
	}
	if err := config.Validate(); err != nil {
		return err
	}
	if !filepath.IsAbs(config.StateDirectory) {
		config.StateDirectory = filepath.Join(filepath.Dir(*configPath), config.StateDirectory)
	}
	if err := config.Validate(); err != nil {
		return err
	}
	if config.UIDirectory != "" && !filepath.IsAbs(config.UIDirectory) {
		config.UIDirectory = filepath.Join(filepath.Dir(*configPath), config.UIDirectory)
	}
	store, err := sqlstore.Open(config.StateDirectory)
	if err != nil {
		return err
	}
	defer store.Close()
	if operation == "bootstrap-admin" {
		if *username == "" || *passwordPath == "" {
			return fmt.Errorf("bootstrap requires --username and --password-file")
		}
		info, err := os.Stat(*passwordPath)
		if err != nil {
			return err
		}
		if !info.Mode().IsRegular() || info.Mode().Perm()&0077 != 0 || info.Size() > 1024 {
			return fmt.Errorf("password file must be private and at most 1024 bytes")
		}
		data, err := os.ReadFile(*passwordPath)
		if err != nil {
			return err
		}
		return server.Bootstrap(context.Background(), store, *username, strings.TrimSuffix(string(data), "\n"))
	}
	app, err := server.New(store, config)
	if err != nil {
		return err
	}
	defer app.Close()
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	httpServer := &http.Server{Addr: config.Listen, Handler: app.Handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second}
	go func() {
		<-ctx.Done()
		app.Close()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = httpServer.Shutdown(shutdown)
	}()
	fmt.Fprintln(os.Stderr, "front-desk listening on", config.Listen)
	if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
