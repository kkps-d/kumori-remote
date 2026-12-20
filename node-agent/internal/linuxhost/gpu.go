package linuxhost

import (
	"context"
	"encoding/csv"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/kkps-d/kumori-remote/node-agent/internal/agent"
)

func (d *Docker) roots() (string, string) {
	sys, dev := d.SysRoot, d.DevRoot
	if sys == "" {
		sys = "/sys"
	}
	if dev == "" {
		dev = "/dev"
	}
	return sys, dev
}
func (d *Docker) gpu(ctx context.Context) ([]string, agent.GPU, error) {
	sys, dev := d.roots()
	pci := d.Config.GPUPCI
	info := agent.GPU{PCI: pci, Name: pci}
	vendor, err := os.ReadFile(filepath.Join(sys, "bus/pci/devices", pci, "vendor"))
	if err != nil {
		return nil, info, fmt.Errorf("configured GPU %s unavailable: %w", pci, err)
	}
	groups := map[uint32]bool{}
	devices := []string{}
	for _, suffix := range []string{"-card", "-render"} {
		device, err := filepath.EvalSymlinks(filepath.Join(dev, "dri/by-path", "pci-"+pci+suffix))
		if err != nil {
			return nil, info, fmt.Errorf("configured GPU DRM device missing: %w", err)
		}
		details, err := os.Stat(device)
		if err != nil {
			return nil, info, err
		}
		stat, ok := details.Sys().(*syscall.Stat_t)
		if !ok {
			return nil, info, fmt.Errorf("could not read device group")
		}
		groups[stat.Gid] = true
		devices = append(devices, device)
	}
	args := []string{}
	switch strings.TrimSpace(string(vendor)) {
	case "0x1002":
		info.Vendor = "AMD"
		info.Capabilities = []string{"DRM", "VA-API runtime"}
		for _, device := range devices {
			args = append(args, "--device", device)
		}
	case "0x10de":
		info.Vendor = "NVIDIA"
		info.Capabilities = []string{"NVIDIA CDI", "NVENC runtime"}
		gpuCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
		defer cancel()
		out, err := d.Execute(gpuCtx, "nvidia-smi", "--id="+pci, "--query-gpu=uuid", "--format=csv,noheader")
		if err != nil {
			return nil, info, err
		}
		uuid := strings.TrimSpace(string(out))
		if !regexp.MustCompile(`^GPU-[a-fA-F0-9-]+$`).MatchString(uuid) {
			return nil, info, fmt.Errorf("invalid NVIDIA GPU identity")
		}
		args = append(args, "--device", "nvidia.com/gpu="+uuid)
	default:
		return nil, info, fmt.Errorf("configured GPU vendor %s is unsupported", strings.TrimSpace(string(vendor)))
	}
	ids := []uint32{}
	for group := range groups {
		ids = append(ids, group)
	}
	sortUint32(ids)
	for _, group := range ids {
		args = append(args, "--group-add", strconv.FormatUint(uint64(group), 10))
	}
	info.Ready = true
	return args, info, nil
}
func sortUint32(values []uint32) {
	for i := 1; i < len(values); i++ {
		for j := i; j > 0 && values[j] < values[j-1]; j-- {
			values[j], values[j-1] = values[j-1], values[j]
		}
	}
}
func uintFile(path string) (*uint64, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	value, err := strconv.ParseUint(strings.TrimSpace(string(data)), 10, 64)
	if err != nil {
		return nil, err
	}
	return &value, nil
}
func gpuCounters(ctx context.Context, execute RunFunc, sys, pci, vendor string) agent.GPU {
	gpu := agent.GPU{PCI: pci, Name: pci, Vendor: vendor}
	if vendor == "AMD" {
		base := filepath.Join(sys, "bus/pci/devices", pci)
		gpu.MemoryTotal, _ = uintFile(filepath.Join(base, "mem_info_vram_total"))
		gpu.MemoryUsed, _ = uintFile(filepath.Join(base, "mem_info_vram_used"))
		if value, err := uintFile(filepath.Join(base, "gpu_busy_percent")); err == nil && *value <= 100 {
			v := float64(*value)
			gpu.Utilization = &v
		}
		gpu.Capabilities = []string{"DRM", "VA-API runtime"}
	} else {
		gpuCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
		defer cancel()
		out, err := execute(gpuCtx, "nvidia-smi", "--id="+pci, "--query-gpu=name,utilization.gpu,memory.total,memory.used", "--format=csv,noheader,nounits")
		if err != nil {
			gpu.Error = err.Error()
			return gpu
		}
		record, err := csv.NewReader(strings.NewReader(string(out))).Read()
		if err != nil || len(record) != 4 {
			gpu.Error = "invalid NVIDIA counters"
			return gpu
		}
		gpu.Name = strings.TrimSpace(record[0])
		if value, err := strconv.ParseFloat(strings.TrimSpace(record[1]), 64); err == nil && value >= 0 && value <= 100 {
			gpu.Utilization = &value
		}
		for i, target := range []**uint64{&gpu.MemoryTotal, &gpu.MemoryUsed} {
			if value, err := strconv.ParseUint(strings.TrimSpace(record[i+2]), 10, 64); err == nil {
				bytes := value * 1024 * 1024
				*target = &bytes
			}
		}
		gpu.Capabilities = []string{"NVIDIA CDI", "NVENC runtime"}
	}
	if gpu.MemoryTotal == nil || gpu.MemoryUsed == nil || gpu.Utilization == nil {
		gpu.Error = "one or more GPU usage counters are unavailable"
	}
	return gpu
}
