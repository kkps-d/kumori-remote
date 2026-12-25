package linuxhost

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

type HostMonitor struct {
	Docker    *Docker
	ProcRoot  string
	lastTotal uint64
	lastIdle  uint64
}

func disk(path string) agent.Disk {
	var s syscall.Statfs_t
	if path == "" {
		return agent.Disk{Error: "storage path unavailable"}
	}
	if err := syscall.Statfs(path, &s); err != nil {
		return agent.Disk{Error: err.Error()}
	}
	return agent.Disk{Total: s.Blocks * uint64(s.Bsize), Available: s.Bavail * uint64(s.Bsize)}
}
func parseCPU(data string) (uint64, uint64, error) {
	fields := strings.Fields(strings.Split(data, "\n")[0])
	if len(fields) < 5 || fields[0] != "cpu" {
		return 0, 0, fmt.Errorf("CPU counters unavailable")
	}
	var total, idle uint64
	for i, field := range fields[1:] {
		if i >= 8 {
			break
		}
		n, err := strconv.ParseUint(field, 10, 64)
		if err != nil {
			return 0, 0, err
		}
		total += n
		if i == 3 || i == 4 {
			idle += n
		}
	}
	return total, idle, nil
}
func parseMemory(data string) (*uint64, *uint64, error) {
	values := map[string]uint64{}
	for _, line := range strings.Split(data, "\n") {
		fields := strings.Fields(line)
		if len(fields) != 3 || fields[2] != "kB" {
			continue
		}
		n, err := strconv.ParseUint(fields[1], 10, 64)
		if err != nil {
			continue
		}
		values[strings.TrimSuffix(fields[0], ":")] = n * 1024
	}
	total, hasTotal := values["MemTotal"]
	available, hasAvailable := values["MemAvailable"]
	if !hasTotal || !hasAvailable {
		return nil, nil, fmt.Errorf("RAM counters unavailable")
	}
	return &total, &available, nil
}
func (h *HostMonitor) Sample(ctx context.Context) agent.Report {
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	report := agent.Report{Observed: time.Now().UTC(), CPUCores: runtime.NumCPU(), Checks: map[string]agent.Check{}, GPUs: []agent.GPU{}}
	proc := h.ProcRoot
	if proc == "" {
		proc = "/proc"
	}
	cpu, err := os.ReadFile(filepath.Join(proc, "stat"))
	if err == nil {
		total, idle, parseErr := parseCPU(string(cpu))
		err = parseErr
		if err == nil {
			if h.lastTotal != 0 && total > h.lastTotal && idle >= h.lastIdle && idle-h.lastIdle <= total-h.lastTotal {
				v := 100 * (1 - float64(idle-h.lastIdle)/float64(total-h.lastTotal))
				report.CPUPercent = &v
			}
			h.lastTotal, h.lastIdle = total, idle
		}
	}
	if err != nil {
		report.CPUError = err.Error()
	} else if report.CPUPercent == nil {
		report.CPUError = "waiting for a second CPU sample"
	}
	memory, err := os.ReadFile(filepath.Join(proc, "meminfo"))
	if err == nil {
		report.MemoryTotal, report.MemoryAvailable, err = parseMemory(string(memory))
	}
	if err != nil {
		report.MemoryError = err.Error()
	}
	info, err := h.Docker.command(ctx, "info", "--format", "{{json .}}")
	dockerRoot := ""
	if err == nil {
		var details struct{ DockerRootDir string }
		err = json.Unmarshal(info, &details)
		dockerRoot = details.DockerRootDir
	}
	report.Checks["docker"] = agent.Check{Ready: err == nil}
	if err != nil {
		report.Checks["docker"] = agent.Check{Reason: err.Error()}
	}
	report.DockerDisk = disk(dockerRoot)
	report.PlayerDisk = disk(dockerRoot)
	if dockerRoot == "" {
		report.PlayerDisk = agent.Disk{Error: "Docker player-volume filesystem is unavailable"}
	}
	for name, check := range h.Docker.StorageChecks(ctx) {
		report.Checks[name] = check
	}
	_, configured, gpuErr := h.Docker.gpu(ctx)
	report.Checks["gpuRuntime"] = agent.Check{Ready: gpuErr == nil}
	if gpuErr != nil {
		report.Checks["gpuRuntime"] = agent.Check{Reason: gpuErr.Error()}
	}
	if h.Docker.Config.GamepadEnabled() {
		_, gamepadErr := h.Docker.gamepad()
		check := agent.Check{Ready: gamepadErr == nil}
		if gamepadErr != nil {
			check.Reason = gamepadErr.Error()
		}
		report.Checks["virtualGamepad"] = check
	}
	sys, _ := h.Docker.roots()
	devices, _ := filepath.Glob(filepath.Join(sys, "bus/pci/devices/*/vendor"))
	for _, device := range devices {
		vendorBytes, err := os.ReadFile(device)
		if err != nil {
			continue
		}
		vendor := ""
		switch strings.TrimSpace(string(vendorBytes)) {
		case "0x1002":
			vendor = "AMD"
		case "0x10de":
			vendor = "NVIDIA"
		default:
			continue
		}
		class, err := os.ReadFile(filepath.Join(filepath.Dir(device), "class"))
		if err != nil || !strings.HasPrefix(strings.TrimSpace(string(class)), "0x03") {
			continue
		}
		pci := filepath.Base(filepath.Dir(device))
		gpu := gpuCounters(ctx, h.Docker.Execute, sys, pci, vendor)
		probe := *h.Docker
		probe.Config.GPUPCI = pci
		_, readiness, probeErr := probe.gpu(ctx)
		gpu.Ready = readiness.Ready
		if probeErr != nil {
			gpu.Error = probeErr.Error()
		}
		report.GPUs = append(report.GPUs, gpu)
	}
	if len(report.GPUs) == 0 && gpuErr != nil {
		configured.Error = gpuErr.Error()
		report.GPUs = append(report.GPUs, configured)
	}
	return report
}
