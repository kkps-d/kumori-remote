package agent

import (
	"context"
	"encoding/json"
	"time"

	protocol "github.com/kkps-d/kumori-remote/control-protocol"
)

type Mount struct {
	Purpose       string `json:"purpose"`
	ContainerPath string `json:"container_path"`
}
type LaunchProfile struct {
	Width       int               `json:"width_px"`
	Height      int               `json:"height_px"`
	FPS         int               `json:"frames_per_second"`
	Quality     string            `json:"quality_preset"`
	Arguments   []string          `json:"arguments"`
	Environment map[string]string `json:"environment"`
}
type Definition struct {
	ID           string          `json:"software_id"`
	Version      string          `json:"software_version"`
	Name         string          `json:"software_name"`
	Description  string          `json:"description"`
	Platform     string          `json:"software_platform"`
	Runtime      string          `json:"execution_environment"`
	Image        string          `json:"container_image"`
	Cover        string          `json:"cover_image"`
	Alternate    string          `json:"alternate_image"`
	Instructions string          `json:"instructions"`
	Mounts       []Mount         `json:"mounts"`
	Launch       LaunchProfile   `json:"launch_profile"`
	Estimates    json.RawMessage `json:"resource_estimates"`
}
type SoftwareStorage struct {
	Server   string `json:"server"`
	Port     string `json:"port"`
	Export   string `json:"export_path"`
	Protocol string `json:"protocol"`
	Access   string `json:"access"`
}
type Entry struct {
	Definition  Definition      `json:"definition"`
	Storage     SoftwareStorage `json:"software_storage"`
	PlayerOwner string          `json:"player_storage_owner"`
}
type Workload struct {
	LobbyID         string           `json:"lobbyId,omitempty"`
	LobbyDetached   bool             `json:"lobbyDetached,omitempty"`
	Display         *DisplaySettings `json:"display,omitempty"`
	ID              string           `json:"workloadId"`
	UserID          string           `json:"userId"`
	Entry           Entry            `json:"catalogEntry"`
	State           string           `json:"state"`
	Reason          string           `json:"reason,omitempty"`
	Diagnostic      string           `json:"diagnostic,omitempty"`
	Created         time.Time        `json:"createdAt"`
	Updated         time.Time        `json:"updatedAt"`
	Deadline        time.Time        `json:"startupDeadline"`
	ImageID         string           `json:"imageId,omitempty"`
	CreateAttempted bool             `json:"createAttempted"`
	AgentURL        string           `json:"agentUrl,omitempty"`
	Failure         bool             `json:"failure"`
	Forced          bool             `json:"forcedTermination,omitempty"`
}

func (w Workload) Terminal() bool { return w.State == "stopped" || w.State == "failed" }

type Command struct {
	CatalogRevision string            `json:"catalogRevision,omitempty"`
	Display         *DisplayOverrides `json:"display,omitempty"`
	SoftwareVersion string            `json:"softwareVersion,omitempty"`
	ID              string            `json:"commandId"`
	WorkloadID      string            `json:"workloadId"`
	UserID          string            `json:"userId,omitempty"`
	SoftwareID      string            `json:"softwareId,omitempty"`
	Expires         time.Time         `json:"expiresAt"`
}
type Result struct {
	Outcome    protocol.Outcome `json:"outcome"`
	Code       protocol.Code    `json:"code,omitempty"`
	Message    string           `json:"message,omitempty"`
	Reused     *bool            `json:"reused,omitempty"`
	Display    *DisplaySettings `json:"display,omitempty"`
	Command    Command          `json:"command"`
	Operation  string           `json:"operation"`
	WorkloadID string           `json:"workloadId"`
}
type Container struct {
	Auxiliary  bool
	WorkloadID string
	UserID     string
	SoftwareID string
	Version    string
	Running    bool
	ExitCode   int
	AgentURL   string
}
type Runtime interface {
	Inventory(context.Context) ([]Container, error)
	ResolveImage(context.Context, Entry) (string, error)
	Create(context.Context, Workload) error
	Start(context.Context, Workload) error
	Ready(context.Context, Workload) (bool, error)
	Remove(context.Context, Workload) (bool, error)
}
type Catalog interface {
	List(context.Context) ([]Entry, error)
}
type Check struct {
	Ready  bool   `json:"ready"`
	Reason string `json:"reason,omitempty"`
}
type Disk struct {
	Total     uint64 `json:"totalBytes"`
	Available uint64 `json:"availableBytes"`
	Error     string `json:"error,omitempty"`
}
type GPU struct {
	PCI          string   `json:"pci"`
	Name         string   `json:"name"`
	Vendor       string   `json:"vendor"`
	Capabilities []string `json:"capabilities"`
	Ready        bool     `json:"ready"`
	Utilization  *float64 `json:"utilizationPercent"`
	MemoryTotal  *uint64  `json:"memoryTotalBytes"`
	MemoryUsed   *uint64  `json:"memoryUsedBytes"`
	Error        string   `json:"error,omitempty"`
}
type Report struct {
	SampleIntervalSeconds int              `json:"sampleIntervalSeconds"`
	Observed              time.Time        `json:"observedAt"`
	CPUCores              int              `json:"cpuCores"`
	CPUPercent            *float64         `json:"cpuPercent"`
	CPUError              string           `json:"cpuError,omitempty"`
	MemoryTotal           *uint64          `json:"memoryTotalBytes"`
	MemoryAvailable       *uint64          `json:"memoryAvailableBytes"`
	MemoryError           string           `json:"memoryError,omitempty"`
	PlayerDisk            Disk             `json:"playerStorage"`
	DockerDisk            Disk             `json:"dockerStorage"`
	GPUs                  []GPU            `json:"gpus"`
	Checks                map[string]Check `json:"checks"`
}
type Monitor interface{ Sample(context.Context) Report }
type Snapshot struct {
	StateID      string         `json:"stateId"`
	Upstream     UpstreamStatus `json:"upstream"`
	Users        []User         `json:"users"`
	NodeID       string         `json:"nodeId"`
	Observed     time.Time      `json:"observedAt"`
	Inventory    Check          `json:"inventory"`
	CatalogError string         `json:"catalogError,omitempty"`
	Workloads    []Workload     `json:"workloads"`
	Report       Report         `json:"report"`
}
