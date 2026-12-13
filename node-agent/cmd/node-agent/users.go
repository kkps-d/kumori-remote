package main

import (
	"context"
	"flag"
	"fmt"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
	"github.com/kkps-d/kumori-remote/node-agent/internal/operator"
)

func runUsers(ctx context.Context, client *operator.Client, args []string) error {
	action := "list"
	if len(args) > 0 && len(args[0]) > 0 && args[0][0] != '-' {
		action = args[0]
		args = args[1:]
	}
	flags := flag.NewFlagSet("users "+action, flag.ContinueOnError)
	id := flags.String("user", "", "stable user ID")
	name := flags.String("name", "", "display name")
	asJSON := flags.Bool("json", false, "emit JSON")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return fmt.Errorf("unexpected users arguments")
	}
	if action == "list" {
		users, err := client.Users(ctx)
		if err != nil {
			return err
		}
		if *asJSON {
			return printJSON(users)
		}
		for _, u := range users {
			status := "active"
			if u.Archived {
				status = "archived"
			}
			fmt.Printf("%-24s %-12s %s\n", operator.Clean(u.ID), status, operator.Clean(u.DisplayName))
		}
		return nil
	}
	if !agent.ValidID(*id) {
		return fmt.Errorf("provide --user with a valid stable user ID")
	}
	var user agent.User
	var err error
	switch action {
	case "add":
		user, err = client.CreateUser(ctx, *id, *name)
	case "rename":
		if *name == "" {
			return fmt.Errorf("provide --name for the display name; the ID stays unchanged")
		}
		user, err = client.UpdateUser(ctx, *id, agent.UserUpdate{DisplayName: name})
	case "archive", "restore":
		archived := action == "archive"
		user, err = client.UpdateUser(ctx, *id, agent.UserUpdate{Archived: &archived})
	default:
		return fmt.Errorf("choose users list, add, rename, archive or restore")
	}
	if err != nil {
		return err
	}
	if *asJSON {
		return printJSON(user)
	}
	fmt.Printf("%s [%s], archived=%t\n", operator.Clean(user.DisplayName), user.ID, user.Archived)
	return nil
}
