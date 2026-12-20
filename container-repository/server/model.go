package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"path"
	"regexp"
	"strings"
	"time"

	"github.com/kkps-d/kumori-remote/container-repository/schema"
	protocol "github.com/kkps-d/kumori-remote/control-protocol"
	"github.com/santhosh-tekuri/jsonschema/v6"
	"go.yaml.in/yaml/v3"
)

type Mount struct {
	Purpose       string `json:"purpose" yaml:"purpose"`
	ContainerPath string `json:"container_path" yaml:"container_path"`
}

type LaunchProfile struct {
	WidthPx         int               `json:"width_px" yaml:"width_px"`
	HeightPx        int               `json:"height_px" yaml:"height_px"`
	FramesPerSecond int               `json:"frames_per_second" yaml:"frames_per_second"`
	QualityPreset   string            `json:"quality_preset" yaml:"quality_preset"`
	Arguments       []string          `json:"arguments" yaml:"arguments"`
	Environment     map[string]string `json:"environment" yaml:"environment"`
}

type ResourceEstimates struct {
	CPUCores          float64 `json:"cpu_cores" yaml:"cpu_cores"`
	MemoryGiB         float64 `json:"memory_gib" yaml:"memory_gib"`
	GraphicsMemoryGiB float64 `json:"graphics_memory_gib" yaml:"graphics_memory_gib"`
	InstallationGiB   float64 `json:"installation_gib" yaml:"installation_gib"`
}

type Definition struct {
	SoftwareID           string            `json:"software_id" yaml:"software_id"`
	SoftwareVersion      string            `json:"software_version" yaml:"software_version"`
	SoftwareName         string            `json:"software_name" yaml:"software_name"`
	Description          string            `json:"description" yaml:"description"`
	SoftwarePlatform     string            `json:"software_platform" yaml:"software_platform"`
	ExecutionEnvironment string            `json:"execution_environment" yaml:"execution_environment"`
	ContainerImage       string            `json:"container_image" yaml:"container_image"`
	CoverImage           string            `json:"cover_image" yaml:"cover_image"`
	AlternateImage       string            `json:"alternate_image" yaml:"alternate_image"`
	Instructions         string            `json:"instructions" yaml:"instructions"`
	Mounts               []Mount           `json:"mounts" yaml:"mounts"`
	LaunchProfile        LaunchProfile     `json:"launch_profile" yaml:"launch_profile"`
	ResourceEstimates    ResourceEstimates `json:"resource_estimates" yaml:"resource_estimates"`
}

type Version struct {
	Definition Definition `json:"definition" yaml:"definition"`
	Published  bool       `json:"published" yaml:"published"`
	Status     string     `json:"status" yaml:"-"`
}

type Software struct {
	SoftwareID    string    `json:"software_id" yaml:"software_id"`
	ActiveVersion string    `json:"active_version" yaml:"active_version"`
	Versions      []Version `json:"versions" yaml:"versions"`
}

type Operation struct {
	ID              string    `json:"operation_id"`
	SoftwareID      string    `json:"software_id"`
	SoftwareVersion string    `json:"software_version"`
	StagingName     string    `json:"staging_directory"`
	Status          string    `json:"status"`
	EntriesChecked  int       `json:"entries_checked"`
	Error           string    `json:"error"`
	StartedAt       time.Time `json:"started_at"`
	FinishedAt      time.Time `json:"finished_at"`
}

type PublicationRecord struct {
	SoftwareID      string `json:"software_id"`
	SoftwareVersion string `json:"software_version"`
}

type RepositoryError struct {
	Status  int
	Message string
}

func (e *RepositoryError) Error() string { return e.Message }

func problem(status int, format string, values ...any) error {
	return &RepositoryError{status, fmt.Sprintf(format, values...)}
}

var identifierPattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$`)

func validIdentifier(value string) bool {
	return identifierPattern.MatchString(value) && value != "." && value != ".."
}

func relativeFile(value string) bool {
	return value != "" && value != "." && !strings.ContainsAny(value, "\\\x00\n\r") &&
		!path.IsAbs(value) && path.Clean(value) == value && value != ".." && !strings.HasPrefix(value, "../")
}

func compileSchema() (*jsonschema.Schema, error) {
	compiler := jsonschema.NewCompiler()
	document, err := jsonschema.UnmarshalJSON(bytes.NewReader(schema.Software))
	if err != nil {
		return nil, err
	}
	if err := compiler.AddResource("software.schema.json", document); err != nil {
		return nil, err
	}
	return compiler.Compile("software.schema.json")
}

func parseDefinition(data []byte, validator *jsonschema.Schema) (Definition, error) {
	var object any
	decoder := yaml.NewDecoder(bytes.NewReader(data))
	if err := decoder.Decode(&object); err != nil {
		return Definition{}, problem(400, "Invalid YAML: %v", err)
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		return Definition{}, problem(400, "Provide exactly one YAML or JSON definition")
	}
	encoded, err := json.Marshal(object)
	if err != nil {
		return Definition{}, problem(400, "Definition must use string property names")
	}
	value, err := jsonschema.UnmarshalJSON(bytes.NewReader(encoded))
	if err != nil {
		return Definition{}, problem(400, "Invalid definition: %v", err)
	}
	if err := validator.Validate(value); err != nil {
		return Definition{}, problem(400, "Definition validation failed: %v", err)
	}
	var definition Definition
	if err := json.Unmarshal(encoded, &definition); err != nil {
		return Definition{}, problem(400, "Invalid definition: %v", err)
	}
	if err := protocol.ValidateImage(definition.ContainerImage, ""); err != nil {
		return Definition{}, problem(400, "%s", err)
	}
	if !validIdentifier(definition.SoftwareID) || !validIdentifier(definition.SoftwareVersion) {
		return Definition{}, problem(400, "Software ID and version must be safe, descriptive names")
	}
	purposes := map[string]bool{}
	paths := map[string]bool{}
	for _, mount := range definition.Mounts {
		if purposes[mount.Purpose] || paths[mount.ContainerPath] ||
			!strings.HasPrefix(mount.ContainerPath, "/") || mount.ContainerPath == "/" ||
			path.Clean(mount.ContainerPath) != mount.ContainerPath || strings.ContainsRune(mount.ContainerPath, '\x00') {
			return Definition{}, problem(400, "Mounts must have unique purposes and distinct, absolute container paths")
		}
		purposes[mount.Purpose] = true
		paths[mount.ContainerPath] = true
	}
	for first := range paths {
		for second := range paths {
			if first != second && strings.HasPrefix(first, second+"/") {
				return Definition{}, problem(400, "Software and player mounts must not overlap")
			}
		}
	}
	for _, artwork := range []struct{ name, value string }{
		{"Cover image", definition.CoverImage},
		{"Alternate image", definition.AlternateImage},
	} {
		if artwork.value != "" && !strings.HasPrefix(artwork.value, "/api/v1/artwork/") && !strings.HasPrefix(artwork.value, "https://") {
			return Definition{}, problem(400, "%s must be an uploaded artwork path or HTTPS URL", artwork.name)
		}
	}
	return definition, nil
}

func errorStatus(err error) int {
	var repositoryError *RepositoryError
	if errors.As(err, &repositoryError) {
		return repositoryError.Status
	}
	return 500
}
