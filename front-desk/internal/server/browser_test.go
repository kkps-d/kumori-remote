package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"image"
	"image/color"
	"image/png"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/kkps-d/kumori-remote/front-desk/internal/domain"
	"github.com/kkps-d/kumori-remote/front-desk/internal/sqlstore"
)

// The opt-in fixture uses the real server/storage/authentication and durable WSS
// simulator. No test-only route is compiled into the front-desk executable.
func TestBrowserFixtureServer(t *testing.T) {
	if os.Getenv("KUMORI_UI_FIXTURE") != "1" {
		t.Skip("browser fixture is started by the Playwright suite")
	}
	directory := t.TempDir()
	store, err := sqlstore.Open(directory)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if err := Bootstrap(context.Background(), store, "operator", testPassword); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	url := "http://" + listener.Addr().String()
	ui, err := filepath.Abs("../../ui/dist")
	if err != nil {
		t.Fatal(err)
	}
	wrapper := &failingRepository{Repository: store}
	app, err := New(wrapper, Config{Origin: url, StateDirectory: directory, Development: true, LocalViewerOrigin: "http://127.0.0.1:5198", UIDirectory: ui})
	if err != nil {
		t.Fatal(err)
	}
	defer app.Close()
	httpServer := &http.Server{Handler: app.Handler()}
	go func() { _ = httpServer.Serve(listener) }()
	defer httpServer.Close()
	f := &fixtureServer{store: store, app: app, directory: directory, failure: wrapper}
	f.admin = newBrowser(t, url, "operator")
	// Helpers use only the URL field of httptest.Server here.
	f.http = &httptest.Server{URL: url}
	f.account(t, "alice", "save-alice")
	f.account(t, "bobby", "save-bobby")
	if os.Getenv("KUMORI_UI_NO_AUTHORITY") == "1" {
		fmt.Println("KUMORI_UI_URL=" + url)
		waitForBrowserStop()
		return
	}
	token := f.enroll(t)
	ledger := filepath.Join(directory, "ledger.json")
	now := time.Now().UTC()
	seed := simState{Results: map[string]protocol.Result{}, Workloads: map[string]protocol.Workload{}, Users: map[string]protocol.User{"existing-local-player": {UserID: "existing-local-player", DisplayName: "Existing player", CreatedAt: now, UpdatedAt: now}}}
	seedBytes, _ := json.Marshal(seed)
	if err := os.WriteFile(ledger, seedBytes, 0600); err != nil {
		t.Fatal(err)
	}
	node := startAuthority(t, f, token, ledger)
	eventually(t, f.ready)
	id := strings.Repeat("c", 64)
	if err := store.Transact(context.Background(), func(s *domain.State) error {
		entry := s.Observation.Catalog["openarena"]
		entry.CoverID = id
		s.Observation.Catalog["openarena"] = entry
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	var imageBytes bytes.Buffer
	cover := image.NewRGBA(image.Rect(0, 0, 640, 400))
	for y := 0; y < 400; y++ {
		for x := 0; x < 640; x++ {
			cover.Set(x, y, color.RGBA{R: 30, G: 85, B: 110, A: 255})
		}
	}
	_ = png.Encode(&imageBytes, cover)
	request, _ := http.NewRequest("PUT", url+"/api/v1/authority/artwork/"+id, bytes.NewReader(imageBytes.Bytes()))
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("X-Kumori-Connection-Id", node.id)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 204 {
		t.Fatal("fixture artwork upload failed", response.StatusCode)
	}
	cpu := 25.0
	memoryTotal := uint64(16 << 30)
	memoryAvailable := uint64(10 << 30)
	gpuUse := 35.0
	vramTotal := uint64(8 << 30)
	vramUsed := uint64(2 << 30)
	node.mu.Lock()
	node.sequence++
	node.send(t, &protocol.Update{Header: node.header("update"), Sequence: node.sequence, ObservedAt: time.Now().UTC(), Inventory: &protocol.Check{Ready: true}, Report: &protocol.Report{SampleIntervalSeconds: 5, ObservedAt: time.Now().UTC(), CPUCores: 8, CPUPercent: &cpu, MemoryTotalBytes: &memoryTotal, MemoryAvailableBytes: &memoryAvailable, PlayerStorage: protocol.Disk{TotalBytes: 100 << 30, AvailableBytes: 75 << 30}, DockerStorage: protocol.Disk{TotalBytes: 100 << 30, AvailableBytes: 75 << 30}, GPUs: []protocol.GPU{{PCI: "0000:01:00.0", Name: "Test GPU", Vendor: "NVIDIA", Capabilities: []string{"Test adapter"}, Ready: true, UtilizationPercent: &gpuUse, MemoryTotalBytes: &vramTotal, MemoryUsedBytes: &vramUsed}}, Checks: map[string]protocol.Check{"docker": {Ready: true}, "softwareStorage": {Ready: true}}}})
	node.mu.Unlock()
	ctx, cancel := context.WithCancel(context.Background())
	published := make(chan struct{})
	go func() {
		defer close(published)
		ticker := time.NewTicker(5 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				node.mu.Lock()
				node.sequence++
				err := node.write(&protocol.Update{Header: node.header("update"), Sequence: node.sequence, ObservedAt: time.Now().UTC(), Inventory: &protocol.Check{Ready: true}})
				node.mu.Unlock()
				if err != nil {
					return
				}
			}
		}
	}()
	defer func() { cancel(); <-published }()
	fmt.Println("KUMORI_UI_URL=" + url)
	waitForBrowserStop()
}

func waitForBrowserStop() {
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	defer signal.Stop(stop)
	<-stop
}
