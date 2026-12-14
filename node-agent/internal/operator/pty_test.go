package operator

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

func TestTUIPTYHelper(t *testing.T) {
	if os.Getenv("KUMORI_TUI_TEST_HELPER") != "1" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := RunTUI(ctx, NewClient(os.Getenv("KUMORI_TUI_TEST_SOCKET"))); err != nil {
		os.Exit(2)
	}
	os.Exit(0)
}
func TestTUIRestoresTerminalAtSupportedSizes(t *testing.T) {
	python, err := exec.LookPath("python3")
	if err != nil {
		t.Skip("python3 is needed for Linux PTY verification")
	}
	socket := filepath.Join(t.TempDir(), "agent.sock")
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	launchCommands := make(chan agent.Command, 2)
	var workloadsMutex sync.Mutex
	workloads := []agent.Workload{{ID: "work", UserID: "alice", State: "running", Entry: tuiEntry("openarena")}}
	mux.HandleFunc("POST /v1/play", func(w http.ResponseWriter, r *http.Request) {
		var command agent.Command
		if err := json.NewDecoder(r.Body).Decode(&command); err != nil {
			t.Error(err)
			w.WriteHeader(400)
			return
		}
		launchCommands <- command
		workloadsMutex.Lock()
		workloads = append(workloads, agent.Workload{ID: command.WorkloadID, UserID: command.UserID, State: "running", Entry: tuiEntry("openarena")})
		workloadsMutex.Unlock()
		w.WriteHeader(202)
		_ = json.NewEncoder(w).Encode(agent.Result{WorkloadID: command.WorkloadID})
	})
	mux.HandleFunc("GET /v1/status", func(w http.ResponseWriter, r *http.Request) {
		workloadsMutex.Lock()
		defer workloadsMutex.Unlock()
		_ = json.NewEncoder(w).Encode(agent.Snapshot{NodeID: "pty-test", Users: []agent.User{{ID: "alice", DisplayName: "Alice"}}, Inventory: agent.Check{Ready: true}, Report: agent.Report{Observed: time.Now()}, Workloads: workloads})
	})
	mux.HandleFunc("GET /v1/catalog", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode([]agent.Entry{tuiEntry("openarena")})
	})
	server := &http.Server{Handler: mux, ReadHeaderTimeout: time.Second}
	go server.Serve(listener)
	defer server.Close()
	const script = `
import os,pty,subprocess,sys,termios,fcntl,struct,select,time
master,slave=pty.openpty()
fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack('HHHH',int(sys.argv[2]),int(sys.argv[3]),0,0))
before=termios.tcgetattr(slave)
env=dict(os.environ,TERM='xterm-256color',KUMORI_TUI_TEST_HELPER='1',KUMORI_TUI_TEST_SOCKET=sys.argv[4])
env.pop('NO_COLOR',None)
if sys.argv[5]=='mono': env['NO_COLOR']='1'
child=subprocess.Popen([sys.argv[1],'-test.run=^TestTUIPTYHelper$'],stdin=slave,stdout=slave,stderr=slave,env=env,start_new_session=True)
data=b''
def pump(seconds):
 global data
 end=time.monotonic()+seconds
 while time.monotonic()<end:
  if select.select([master],[],[],0.05)[0]:
   try: chunk=os.read(master,65536)
   except OSError: break
   data+=chunk
   if b'\x1b[6n' in chunk: os.write(master,b'\x1b[1;1R')
   if b'\x1b]11;?' in chunk: os.write(master,b'\x1b]11;rgb:0000/0000/0000\x1b\\')
try:
 pump(1.2)
 os.write(master,b'4');pump(.3)
 assert b'User IDs' in data, data[-5000:]
 os.write(master,b'n');pump(.3)
 assert b'Stable user ID' in data, data[-5000:]
 os.write(master,b'\x1b');pump(.3)
 os.write(master,b'3');pump(.3)
 os.write(master,b'\r');pump(.3)
 assert b'Choose a user ID' in data, data[-5000:]
 os.write(master,b'\r');pump(.3)
 assert b'Display overrides' in data and b'FPS' in data, data[-5000:]
 os.write(master,b'\t1920\t1080\t120\t');pump(.4)
 os.write(master,b'\r');pump(.4)
 assert b'Accepted for workload' in data, data[-5000:]
 assert b'Game sessions' in data, data[-5000:]
 pump(2.2)
 os.write(master,b'\x1b');pump(.3)
 os.write(master,b'2s');pump(.4)
 assert b'Save inside the game' in data, data[-5000:]
 os.write(master,b'\x1b');pump(.3)
 os.write(master,b'q');pump(.4)
 child.wait(timeout=5)
 assert child.returncode==0, data[-5000:]
 assert termios.tcgetattr(slave)==before, 'terminal attributes were not restored'
 assert b'\x1b[?1049l' in data, 'alternate screen was not restored'
 print('Verified TUI navigation, forms, confirmation and terminal restoration at '+sys.argv[3]+'x'+sys.argv[2])
finally:
 if child.poll() is None: child.kill();child.wait()
 os.close(master);os.close(slave)
`
	for _, screen := range []struct {
		width, height int
		mode          string
	}{{80, 24, "mono"}, {120, 40, "mono"}, {80, 24, "color"}, {120, 40, "color"}} {
		t.Run(strconv.Itoa(screen.width)+"x"+strconv.Itoa(screen.height)+"/"+screen.mode, func(t *testing.T) {
			cmd := exec.Command(python, "-c", script, os.Args[0], strconv.Itoa(screen.height), strconv.Itoa(screen.width), socket, screen.mode)
			if output, err := cmd.CombinedOutput(); err != nil {
				t.Fatalf("%s\n%v", output, err)
			} else {
				t.Log(string(output))
			}
			select {
			case command := <-launchCommands:
				if command.UserID != "alice" || command.Display == nil || command.Display.Width == nil || *command.Display.Width != 1920 || command.Display.Height == nil || *command.Display.Height != 1080 || command.Display.FPS == nil || *command.Display.FPS != 120 {
					t.Fatalf("terminal form submitted wrong display: %+v", command)
				}
			case <-time.After(time.Second):
				t.Fatal("terminal form did not submit launch")
			}
		})
	}
}
