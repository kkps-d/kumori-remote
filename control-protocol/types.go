// Package protocol defines the platform-independent execution authority v1 wire format.
package protocol

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net"
	"net/url"
	"regexp"
	"strconv"
	"time"
)

// InventoryOwnershipConflictReason is retained in v1's Check reason field so
// receivers can distinguish ownership conflicts from transient inventory loss.
const InventoryOwnershipConflictReason = "conflicting or unrecognized owned containers require operator resolution"

const (
	ErrorUnavailable       = "unavailable" // A transient connection error; never a command outcome.
	Subprotocol            = "kumori.authority.v1"
	Endpoint               = "/api/v1/authority/connect"
	MaxMessageBytes        = 1 << 20
	MaxJSONDepth           = 64
	MaxPageBytes           = 256 << 10
	MaxSnapshotBytes       = 32 << 20
	MaxPageItems           = 128
	MaxLookupIDs           = 32
	MaxPendingAdmissions   = 64
	HelloTimeout           = 5 * time.Second
	SnapshotTimeout        = 30 * time.Second
	SnapshotAckTimeout     = 5 * time.Second
	PingInterval           = 15 * time.Second
	PongTimeout            = 45 * time.Second
	PublishInterval        = 5 * time.Second
	ReadinessMaxAge        = 15 * time.Second
	CatalogRefreshInterval = 30 * time.Second
	CatalogMaxAge          = 90 * time.Second
	ResultWait             = 15 * time.Second
	CommandValidity        = 5 * time.Minute
	MaxCommandValidity     = 10 * time.Minute
	WriteTimeout           = 5 * time.Second
	CloseSuperseded        = 4001
	CloseRevoked           = 4003
)

type Operation string

const (
	Play Operation = "play"
	Stop Operation = "stop"
)

type Outcome string

const (
	Accepted    Outcome = "accepted"
	Rejected    Outcome = "rejected"
	Unavailable Outcome = "unavailable"
)

type Code string

const (
	RegistryUnavailable Code = "registryUnavailable"
	RegistryDenied      Code = "registryDenied"
	ImageUnavailable    Code = "imageUnavailable"
	InvalidCommand      Code = "invalidCommand"
	InvalidDisplay      Code = "invalidDisplay"
	CommandExpired      Code = "commandExpired"
	CommandConflict     Code = "commandConflict"
	WorkloadIDUsed      Code = "workloadIdUsed"
	WorkloadNotFound    Code = "workloadNotFound"
	NodeUnavailable     Code = "nodeUnavailable"
	CatalogUnavailable  Code = "catalogUnavailable"
	CatalogChanged      Code = "catalogChanged"
	SoftwareUnavailable Code = "softwareUnavailable"
	UserArchived        Code = "userArchived"
	PersistenceFailed   Code = "persistenceFailed"
)

var identifier = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$`)

func ValidID(s string) bool { return identifier.MatchString(s) }

// NewID returns an identifier with 128 bits of cryptographic randomness.
func NewID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}

type Header struct {
	Type         string `json:"type" required:"true"`
	ConnectionID string `json:"connectionId" required:"true"`
}
type Hello struct {
	Type         string `json:"type" required:"true"`
	AuthorityID  string `json:"authorityId" required:"true"`
	StateID      string `json:"stateId" required:"true"`
	BootID       string `json:"bootId" required:"true"`
	AgentVersion string `json:"agentVersion" required:"true"`
	Kind         string `json:"kind" required:"true"`
}
type Welcome struct {
	Header
	FrontDeskID string `json:"frontDeskId" required:"true"`
}
type Display struct {
	Width  int `json:"width" required:"true"`
	Height int `json:"height" required:"true"`
	FPS    int `json:"fps" required:"true"`
}
type DisplayOverrides struct {
	Width  *int `json:"width,omitempty"`
	Height *int `json:"height,omitempty"`
	FPS    *int `json:"fps,omitempty"`
}
type Command struct {
	CommandID       string            `json:"commandId" required:"true"`
	WorkloadID      string            `json:"workloadId" required:"true"`
	UserID          string            `json:"userId,omitempty"`
	SoftwareID      string            `json:"softwareId,omitempty"`
	SoftwareVersion string            `json:"softwareVersion,omitempty"`
	CatalogRevision string            `json:"catalogRevision,omitempty"`
	Display         *DisplayOverrides `json:"display,omitempty"`
	ExpiresAt       time.Time         `json:"expiresAt" required:"true"`
}
type CommandMessage struct {
	Header
	Operation Operation `json:"operation" required:"true"`
	Command   Command   `json:"command" required:"true"`
}
type Result struct {
	Header
	CommandID  string    `json:"commandId" required:"true"`
	Operation  Operation `json:"operation" required:"true"`
	Outcome    Outcome   `json:"outcome" required:"true"`
	WorkloadID string    `json:"workloadId,omitempty"`
	Reused     *bool     `json:"reused,omitempty"`
	Display    *Display  `json:"display,omitempty"`
	Code       Code      `json:"code,omitempty"`
	Message    string    `json:"message,omitempty"`
}
type User struct {
	UserID      string    `json:"userId" required:"true"`
	DisplayName string    `json:"displayName" required:"true"`
	Archived    bool      `json:"archived" required:"true"`
	CreatedAt   time.Time `json:"createdAt" required:"true"`
	UpdatedAt   time.Time `json:"updatedAt" required:"true"`
}
type Workload struct {
	LocalAgentURL     string    `json:"localAgentUrl,omitempty"`
	WorkloadID        string    `json:"workloadId" required:"true"`
	UserID            string    `json:"userId" required:"true"`
	SoftwareID        string    `json:"softwareId" required:"true"`
	SoftwareVersion   string    `json:"softwareVersion" required:"true"`
	State             string    `json:"state" required:"true"`
	Display           Display   `json:"display" required:"true"`
	CreatedAt         time.Time `json:"createdAt" required:"true"`
	UpdatedAt         time.Time `json:"updatedAt" required:"true"`
	Reason            string    `json:"reason,omitempty"`
	Diagnostic        string    `json:"diagnostic,omitempty"`
	ImageID           string    `json:"imageId,omitempty"`
	ForcedTermination bool      `json:"forcedTermination,omitempty"`
}
type CatalogEntry struct {
	CoverID              string  `json:"coverId,omitempty"`
	SoftwareID           string  `json:"softwareId" required:"true"`
	SoftwareVersion      string  `json:"softwareVersion" required:"true"`
	SoftwareName         string  `json:"softwareName" required:"true"`
	Description          string  `json:"description" required:"true"`
	SoftwarePlatform     string  `json:"softwarePlatform" required:"true"`
	ExecutionEnvironment string  `json:"executionEnvironment" required:"true"`
	LaunchDefaults       Display `json:"launchDefaults" required:"true"`
}
type Check struct {
	Ready  bool   `json:"ready" required:"true"`
	Reason string `json:"reason,omitempty"`
}
type Disk struct {
	TotalBytes     uint64 `json:"totalBytes" required:"true"`
	AvailableBytes uint64 `json:"availableBytes" required:"true"`
	Error          string `json:"error,omitempty"`
}
type GPU struct {
	PCI                string   `json:"pci" required:"true"`
	Name               string   `json:"name" required:"true"`
	Vendor             string   `json:"vendor" required:"true"`
	Capabilities       []string `json:"capabilities" required:"true"`
	Ready              bool     `json:"ready" required:"true"`
	UtilizationPercent *float64 `json:"utilizationPercent" required:"true" nullable:"true"`
	MemoryTotalBytes   *uint64  `json:"memoryTotalBytes" required:"true" nullable:"true"`
	MemoryUsedBytes    *uint64  `json:"memoryUsedBytes" required:"true" nullable:"true"`
	Error              string   `json:"error,omitempty"`
}
type Report struct {
	SampleIntervalSeconds int              `json:"sampleIntervalSeconds" required:"true"`
	ObservedAt            time.Time        `json:"observedAt" required:"true"`
	CPUCores              int              `json:"cpuCores" required:"true"`
	CPUPercent            *float64         `json:"cpuPercent" required:"true" nullable:"true"`
	CPUError              string           `json:"cpuError,omitempty"`
	MemoryTotalBytes      *uint64          `json:"memoryTotalBytes" required:"true" nullable:"true"`
	MemoryAvailableBytes  *uint64          `json:"memoryAvailableBytes" required:"true" nullable:"true"`
	MemoryError           string           `json:"memoryError,omitempty"`
	PlayerStorage         Disk             `json:"playerStorage" required:"true"`
	DockerStorage         Disk             `json:"dockerStorage" required:"true"`
	GPUs                  []GPU            `json:"gpus" required:"true"`
	Checks                map[string]Check `json:"checks" required:"true"`
}
type CatalogStatus struct {
	Available  bool       `json:"available" required:"true"`
	Revision   string     `json:"revision,omitempty"`
	ObservedAt *time.Time `json:"observedAt,omitempty"`
	Reason     string     `json:"reason,omitempty"`
}
type Counts struct {
	Users     int `json:"users" required:"true"`
	Workloads int `json:"workloads" required:"true"`
	Catalog   int `json:"catalog" required:"true"`
}
type SnapshotIdentity struct {
	Header
	SnapshotID string `json:"snapshotId" required:"true"`
	Sequence   uint64 `json:"sequence" required:"true"`
}
type SnapshotBegin struct {
	SnapshotIdentity
	ObservedAt    time.Time     `json:"observedAt" required:"true"`
	Inventory     Check         `json:"inventory" required:"true"`
	Report        *Report       `json:"report" required:"true" nullable:"true"`
	CatalogStatus CatalogStatus `json:"catalogStatus" required:"true"`
	Counts        Counts        `json:"counts" required:"true"`
}

// SnapshotPage items are validated as User, Workload or CatalogEntry according
// to Collection. Receivers unmarshal each raw item into that projection.
type SnapshotPage struct {
	SnapshotIdentity
	Collection string            `json:"collection" required:"true"`
	Offset     int               `json:"offset" required:"true"`
	Items      []json.RawMessage `json:"items" required:"true"`
}

type SnapshotEnd struct{ SnapshotIdentity }
type SnapshotAck struct{ SnapshotIdentity }
type Update struct {
	Header
	Sequence      uint64         `json:"sequence" required:"true"`
	ObservedAt    time.Time      `json:"observedAt" required:"true"`
	Users         []User         `json:"users,omitempty"`
	Workloads     []Workload     `json:"workloads,omitempty"`
	Inventory     *Check         `json:"inventory,omitempty"`
	Report        *Report        `json:"report,omitempty"`
	CatalogStatus *CatalogStatus `json:"catalogStatus,omitempty"`
}
type Lookup struct {
	Header
	RequestID  string   `json:"requestId" required:"true"`
	CommandIDs []string `json:"commandIds" required:"true"`
}
type LookupEntry struct {
	CommandID string  `json:"commandId" required:"true"`
	Status    string  `json:"status" required:"true"`
	Result    *Result `json:"result,omitempty"`
}
type LookupResult struct {
	Header
	RequestID string        `json:"requestId" required:"true"`
	Results   []LookupEntry `json:"results" required:"true"`
}
type Resync struct{ Header }
type Error struct {
	Type         string `json:"type" required:"true"`
	ConnectionID string `json:"connectionId,omitempty"`
	Code         string `json:"code" required:"true"`
	Message      string `json:"message" required:"true"`
}

// MarshalJSON preserves a present empty upsert collection; nil means omitted.
func (u Update) MarshalJSON() ([]byte, error) {
	type plain Update
	data, err := json.Marshal(plain(u))
	if err != nil {
		return nil, err
	}
	var object map[string]json.RawMessage
	if err := json.Unmarshal(data, &object); err != nil {
		return nil, err
	}
	if u.Users != nil {
		object["users"], err = json.Marshal(u.Users)
		if err != nil {
			return nil, err
		}
	}
	if u.Workloads != nil {
		object["workloads"], err = json.Marshal(u.Workloads)
		if err != nil {
			return nil, err
		}
	}
	return json.Marshal(object)
}

// ValidCoverID accepts the opaque SHA-256 artwork reference shared by both peers.
var coverIdentity = regexp.MustCompile(`^[a-f0-9]{64}$`)

func ValidCoverID(id string) bool { return coverIdentity.MatchString(id) }

// ValidLocalAgentURL allows only the credential-free loopback HTTP listener.
func ValidLocalAgentURL(value string) bool {
	u, err := url.Parse(value)
	if err != nil {
		return false
	}
	ip := net.ParseIP(u.Hostname())
	port, err := strconv.Atoi(u.Port())
	return err == nil && port > 0 && port <= 65535 && ip != nil && ip.IsLoopback() && u.Scheme == "http" && u.User == nil && u.RawQuery == "" && !u.ForceQuery && u.Fragment == "" && (u.Path == "" || u.Path == "/")
}
