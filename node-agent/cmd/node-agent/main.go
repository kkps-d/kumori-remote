package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
	"github.com/kkps-d/kumori-remote/node-agent/internal/linuxhost"
	"github.com/kkps-d/kumori-remote/node-agent/internal/operator"
	"github.com/kkps-d/kumori-remote/node-agent/internal/upstream"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, operator.Clean(err.Error()))
		os.Exit(1)
	}
}
func run() error {
	flags := flag.NewFlagSet("node-agent", flag.ContinueOnError)
	configFile := flags.String("config", "", "path to private node configuration JSON")
	flags.Usage = func() {
		fmt.Fprintln(flags.Output(), "Usage: node-agent --config FILE <serve|catalog|play|stop|status|monitor|users|tui> [options]")
		flags.PrintDefaults()
	}
	if err := flags.Parse(os.Args[1:]); err != nil {
		return err
	}
	if flags.NArg() < 1 {
		flags.Usage()
		return fmt.Errorf("choose a command")
	}
	if *configFile == "" {
		return fmt.Errorf("--config is required before the command")
	}
	config, err := agent.LoadConfig(*configFile)
	if err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	command := flags.Arg(0)
	if command == "users" {
		return runUsers(ctx, operator.NewClient(config.Socket()), flags.Args()[1:])
	}
	options := flag.NewFlagSet(command, flag.ContinueOnError)
	asJSON := options.Bool("json", false, "emit JSON")
	user := options.String("user", "", "stable user identifier")
	software := options.String("software", "", "active catalog software identifier")
	workload := options.String("workload", "", "workload identifier")
	commandID := options.String("command-id", "", "reuse a command identifier for delivery retries")
	once := options.Bool("once", false, "print one monitoring snapshot")
	width := options.Int("width", 0, "game display width in pixels (omit for catalog default)")
	height := options.Int("height", 0, "game display height in pixels (omit for catalog default)")
	fps := options.Int("fps", 0, "game display frame rate (omit for catalog default)")
	if err := options.Parse(flags.Args()[1:]); err != nil {
		return err
	}
	if options.NArg() != 0 {
		return fmt.Errorf("unexpected positional arguments")
	}
	display := &agent.DisplayOverrides{}
	options.Visit(func(f *flag.Flag) {
		switch f.Name {
		case "width":
			display.Width = width
		case "height":
			display.Height = height
		case "fps":
			display.FPS = fps
		}
	})
	hasDisplay := display.Width != nil || display.Height != nil || display.FPS != nil
	if hasDisplay && command != "play" {
		return fmt.Errorf("--width, --height and --fps are only supported for play")
	}
	if err := display.Validate(); err != nil {
		return err
	}
	client := operator.NewClient(config.Socket())
	switch command {
	case "serve":
		data, err := agent.ReadPrivateFile(config.TokenFile, 4096)
		if err != nil {
			return err
		}
		secret := strings.TrimSpace(string(data))
		if secret == "" || strings.ContainsAny(secret, "\r\n") {
			return fmt.Errorf("catalog token file must contain one nonempty token")
		}
		store, err := linuxhost.OpenStore(config.StateDir)
		if err != nil {
			return err
		}
		defer store.Close()
		docker := &linuxhost.Docker{Config: config, Execute: linuxhost.Run}
		monitor := &linuxhost.HostMonitor{Docker: docker}
		manager, err := agent.NewManager(config, docker, agent.Repository{URL: config.RepositoryURL, Token: secret}, monitor, store)
		if err != nil {
			return err
		}
		workerDone := make(chan struct{})
		go func() { defer close(workerDone); manager.Run(ctx) }()
		connection, err := upstream.New(config, manager)
		if err != nil {
			cancel()
			<-workerDone
			return err
		}
		upstreamDone := make(chan struct{})
		go func() { defer close(upstreamDone); connection.Run(ctx) }()
		err = operator.Serve(ctx, config.Socket(), operator.Handler(manager))
		cancel()
		<-upstreamDone
		<-workerDone
		return err
	case "tui":
		return operator.RunTUI(ctx, client)
	case "catalog":
		entries, err := client.Catalog(ctx)
		if err != nil {
			return err
		}
		if *asJSON {
			return printJSON(entries)
		}
		for _, e := range entries {
			fmt.Printf("%-20s %-16s %s\n", operator.Clean(e.Definition.ID), operator.Clean(e.Definition.Version), operator.Clean(e.Definition.Name))
		}
		return nil
	case "status", "monitor":
		for {
			s, err := client.Snapshot(ctx)
			if err != nil {
				return err
			}
			if *asJSON {
				err = printJSON(s)
			} else {
				fmt.Println(operator.SnapshotText(s))
			}
			if err != nil {
				return err
			}
			if command == "status" || *once {
				return nil
			}
			select {
			case <-ctx.Done():
				return nil
			case <-time.After(2 * time.Second):
			}
		}
	case "play", "stop":
		id := *workload
		if command == "play" && id == "" {
			id = operator.NewID()
		}
		request := operator.NewCommand(id)
		request.UserID = *user
		request.SoftwareID = *software
		if hasDisplay {
			request.Display = display
		}
		if *commandID != "" {
			request.ID = *commandID
		}
		fmt.Fprintf(os.Stderr, "commandId=%s workloadId=%s\n", operator.Clean(request.ID), operator.Clean(request.WorkloadID))
		var result agent.Result
		if command == "play" {
			result, err = client.Play(ctx, request)
		} else {
			result, err = client.Stop(ctx, request)
		}
		if err != nil {
			return err
		}
		if *asJSON {
			return printJSON(result)
		}
		fmt.Printf("%s accepted for workload %s; use status to observe completion.\n", command, result.WorkloadID)
		return nil
	default:
		return fmt.Errorf("unknown command %q", command)
	}
}
func printJSON(value any) error {
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	return encoder.Encode(value)
}
