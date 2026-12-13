package operator

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"time"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

func Handler(manager *agent.Manager) http.Handler {
	mux := http.NewServeMux()
	write := func(w http.ResponseWriter, status int, result any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(result)
	}
	failure := func(w http.ResponseWriter, err error) { write(w, 400, map[string]string{"error": err.Error()}) }
	mux.HandleFunc("GET /v1/status", func(w http.ResponseWriter, r *http.Request) { write(w, 200, manager.Snapshot()) })
	mux.HandleFunc("GET /v1/catalog", func(w http.ResponseWriter, r *http.Request) {
		entries, err := manager.ListCatalog(r.Context())
		if err != nil {
			failure(w, err)
			return
		}
		write(w, 200, entries)
	})
	mux.HandleFunc("GET /v1/users", func(w http.ResponseWriter, r *http.Request) { write(w, 200, manager.Users()) })
	mux.HandleFunc("POST /v1/users", func(w http.ResponseWriter, r *http.Request) {
		var request struct {
			ID          string `json:"userId"`
			DisplayName string `json:"displayName"`
		}
		if err := decodeRequest(w, r, &request); err != nil {
			failure(w, err)
			return
		}
		user, err := manager.CreateUser(request.ID, request.DisplayName)
		if err != nil {
			failure(w, err)
			return
		}
		write(w, 200, user)
	})
	mux.HandleFunc("PATCH /v1/users/{userId}", func(w http.ResponseWriter, r *http.Request) {
		var update agent.UserUpdate
		if err := decodeRequest(w, r, &update); err != nil {
			failure(w, err)
			return
		}
		user, err := manager.UpdateUser(r.PathValue("userId"), update)
		if err != nil {
			failure(w, err)
			return
		}
		write(w, 200, user)
	})
	for _, operation := range []string{"play", "stop"} {
		mux.HandleFunc("POST /v1/"+operation, func(w http.ResponseWriter, r *http.Request) {
			var command agent.Command
			decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10))
			decoder.DisallowUnknownFields()
			if err := decoder.Decode(&command); err != nil {
				failure(w, err)
				return
			}
			var trailing any
			if err := decoder.Decode(&trailing); err != io.EOF {
				failure(w, fmt.Errorf("provide exactly one command"))
				return
			}
			var result agent.Result
			var err error
			if operation == "play" {
				result, err = manager.Play(r.Context(), command)
			} else {
				result, err = manager.Stop(r.Context(), command)
			}
			if err != nil {
				failure(w, err)
				return
			}
			write(w, 202, result)
		})
	}
	return mux
}
func Serve(ctx context.Context, socket string, handler http.Handler) error {
	if existing, err := os.Lstat(socket); err == nil {
		if existing.Mode()&os.ModeSocket == 0 {
			return fmt.Errorf("refusing to replace non-socket %s", socket)
		}
		if err := os.Remove(socket); err != nil {
			return err
		}
	} else if !os.IsNotExist(err) {
		return err
	}
	listener, err := net.Listen("unix", socket)
	if err != nil {
		return err
	}
	defer listener.Close()
	defer os.Remove(socket)
	if err := os.Chmod(socket, 0600); err != nil {
		return err
	}
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 25 * time.Second, WriteTimeout: 25 * time.Second, IdleTimeout: 30 * time.Second}
	done := make(chan struct{})
	defer close(done)
	go func() {
		select {
		case <-ctx.Done():
			shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			_ = server.Shutdown(shutdown)
		case <-done:
		}
	}()
	err = server.Serve(listener)
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}

func decodeRequest(w http.ResponseWriter, r *http.Request, target any) error {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return err
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return fmt.Errorf("provide exactly one JSON object")
	}
	return nil
}
