package linuxhost

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

func hidrawMajor(data string) (int, error) {
	characters := false
	for _, line := range strings.Split(data, "\n") {
		line = strings.TrimSpace(line)
		if line == "Character devices:" {
			characters = true
			continue
		}
		if line == "Block devices:" {
			characters = false
			continue
		}
		fields := strings.Fields(line)
		if characters && len(fields) == 2 && fields[1] == "hidraw" {
			major, err := strconv.Atoi(fields[0])
			if err == nil && major > 0 && major <= 4095 {
				return major, nil
			}
			return 0, fmt.Errorf("invalid hidraw character device major")
		}
	}
	return 0, fmt.Errorf("hidraw character device major is unavailable; enable HIDRAW kernel support")
}

func (d *Docker) gamepad() ([]string, error) {
	if !d.Config.GamepadEnabled() {
		return nil, nil
	}
	_, dev := d.roots()
	args := []string{"--security-opt", "no-new-privileges"}
	for _, name := range []string{"uinput", "uhid"} {
		path := filepath.Join(dev, name)
		info, err := os.Stat(path)
		if err != nil {
			return nil, fmt.Errorf("virtual gamepad requires %s: %w", path, err)
		}
		if info.Mode()&os.ModeCharDevice == 0 {
			return nil, fmt.Errorf("virtual gamepad requires a character device at %s", path)
		}
		args = append(args, "--device", path+":/dev/kumori-gamepad/"+name+":rw")
	}
	proc := d.ProcRoot
	if proc == "" {
		proc = "/proc"
	}
	data, err := os.ReadFile(filepath.Join(proc, "devices"))
	if err != nil {
		return nil, fmt.Errorf("virtual gamepad device discovery: %w", err)
	}
	major, err := hidrawMajor(string(data))
	if err != nil {
		return nil, err
	}
	return append(args, "--device-cgroup-rule", "c 13:* rwm", "--device-cgroup-rule", fmt.Sprintf("c %d:* rwm", major)), nil
}
