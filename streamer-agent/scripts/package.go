package main

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"crypto/sha256"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

var releaseLabel = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)?$`)

type releasePlatform struct {
	name         string
	target       string
	executable   string
	instructions string
}

type archiveFile struct {
	name string
	data []byte
	mode fs.FileMode
}

type releaseMetadata struct {
	Component        string `json:"component"`
	Version          string `json:"version"`
	SourceVersion    string `json:"source_version"`
	SourceCommit     string `json:"source_commit"`
	SourceDirty      bool   `json:"source_dirty"`
	BuiltAt          string `json:"built_at"`
	Target           string `json:"target"`
	Platform         string `json:"platform"`
	Rustc            string `json:"rustc"`
	Go               string `json:"go"`
	GStreamer        string `json:"gstreamer"`
	BundledGStreamer bool   `json:"bundled_gstreamer"`
}

func main() {
	version := flag.String("version", "", "Release label, for example 0.1.0-alpha.1")
	flag.Parse()
	if flag.NArg() != 0 {
		fmt.Fprintln(os.Stderr, "Unexpected positional arguments")
		os.Exit(1)
	}
	if err := packageRelease(*version); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func platformFor(system, architecture, osRelease string) (releasePlatform, error) {
	if architecture != "amd64" {
		return releasePlatform{}, fmt.Errorf("agent releases require an x86-64 build machine")
	}
	switch system {
	case "windows":
		return releasePlatform{"windows-x86_64", "x86_64-pc-windows-msvc", "streamer-agent.exe", "distribution-windows-setup.md"}, nil
	case "linux":
		values := make(map[string]string)
		for line := range strings.SplitSeq(osRelease, "\n") {
			key, value, ok := strings.Cut(line, "=")
			if ok {
				values[key] = strings.Trim(value, `"'`)
			}
		}
		if values["ID"] != "ubuntu" || values["VERSION_ID"] != "26.04" {
			return releasePlatform{}, fmt.Errorf("Linux releases must be built on Ubuntu 26.04 LTS")
		}
		return releasePlatform{"ubuntu-26.04-x86_64", "x86_64-unknown-linux-gnu", "streamer-agent", "distribution-linux-setup.md"}, nil
	default:
		return releasePlatform{}, fmt.Errorf("agent releases support Ubuntu 26.04 and Windows only")
	}
}

func capture(directory, command string, arguments ...string) (string, error) {
	process := exec.Command(command, arguments...)
	process.Dir = directory
	var stderr strings.Builder
	process.Stderr = &stderr
	output, err := process.Output()
	if err != nil {
		return "", fmt.Errorf("%s: %w: %s", command, err, strings.TrimSpace(stderr.String()))
	}
	return strings.TrimSpace(string(output)), nil
}

func packageRelease(version string) error {
	if !releaseLabel.MatchString(version) {
		return fmt.Errorf("pass --version with a release label such as 0.1.0-alpha.1")
	}
	var osRelease []byte
	if runtime.GOOS == "linux" {
		var err error
		osRelease, err = os.ReadFile("/etc/os-release")
		if err != nil {
			return err
		}
	}
	platform, err := platformFor(runtime.GOOS, runtime.GOARCH, string(osRelease))
	if err != nil {
		return err
	}
	repository, err := capture("", "git", "rev-parse", "--show-toplevel")
	if err != nil {
		return err
	}
	module := filepath.Join(repository, "streamer-agent")
	manifest := filepath.Join(module, "Cargo.toml")
	rustc, err := capture(repository, "rustc", "-vV")
	if err != nil {
		return err
	}
	var nativeToolchain bool
	for line := range strings.SplitSeq(rustc, "\n") {
		if strings.TrimSpace(line) == "host: "+platform.target {
			nativeToolchain = true
		}
	}
	if !nativeToolchain {
		return fmt.Errorf("use the native Rust toolchain for %s", platform.target)
	}
	pkgConfig := os.Getenv("PKG_CONFIG")
	if pkgConfig == "" {
		pkgConfig = "pkg-config"
	}
	gstreamer, err := capture(repository, pkgConfig, "--modversion", "gstreamer-1.0")
	if err != nil {
		return err
	}
	commit, err := capture(repository, "git", "rev-parse", "HEAD")
	if err != nil {
		return err
	}
	status, err := capture(repository, "git", "status", "--porcelain", "--untracked-files=normal")
	if err != nil {
		return err
	}
	// Cargo already parses TOML; its JSON metadata avoids another parser dependency.
	cargoJSON, err := capture(repository, "cargo", "metadata", "--no-deps", "--format-version", "1", "--locked", "--manifest-path", manifest)
	if err != nil {
		return err
	}
	var cargo struct {
		Packages []struct{ Name, Version string }
	}
	if err := json.Unmarshal([]byte(cargoJSON), &cargo); err != nil {
		return err
	}
	var sourceVersion string
	for _, pkg := range cargo.Packages {
		if pkg.Name == "streamer-agent" {
			sourceVersion = pkg.Version
		}
	}
	if sourceVersion == "" {
		return fmt.Errorf("Cargo metadata did not contain streamer-agent")
	}
	targetDirectory := filepath.Join(module, "target")
	build := exec.Command("cargo", "build", "--release", "--locked", "--manifest-path", manifest, "--target", platform.target, "--target-dir", targetDirectory)
	build.Dir = repository
	build.Stdout = os.Stdout
	build.Stderr = os.Stderr
	if err := build.Run(); err != nil {
		return fmt.Errorf("release build: %w", err)
	}

	var files []archiveFile
	for _, source := range []struct {
		path string
		name string
		mode fs.FileMode
	}{
		{filepath.Join(targetDirectory, platform.target, "release", platform.executable), platform.executable, 0o755},
		{filepath.Join(module, "streamer-agent.example.toml"), "streamer-agent.example.toml", 0o644},
		{filepath.Join(module, "docs", platform.instructions), "README.md", 0o644},
		{filepath.Join(module, "docs", "known-issues.md"), "KNOWN-ISSUES.md", 0o644},
	} {
		data, err := os.ReadFile(source.path)
		if err != nil {
			return err
		}
		if source.name == "KNOWN-ISSUES.md" {
			// The archive moves this document outside its original docs directory.
			url := "https://github.com/kkps-d/kumori-remote/blob/" + commit + "/streamer-agent/docs/windows-setup.md"
			data = []byte(strings.ReplaceAll(string(data), "](windows-setup.md)", "]("+url+")"))
		}
		files = append(files, archiveFile{source.name, data, source.mode})
	}
	builtAt := time.Now().UTC()
	metadata, err := json.MarshalIndent(releaseMetadata{
		Component: "streamer-agent", Version: version, SourceVersion: sourceVersion,
		SourceCommit: commit, SourceDirty: status != "", BuiltAt: builtAt.Format(time.RFC3339Nano),
		Target: platform.target, Platform: platform.name, Rustc: rustc, Go: runtime.Version(), GStreamer: gstreamer,
	}, "", "  ")
	if err != nil {
		return err
	}
	files = append(files, archiveFile{"release.json", append(metadata, '\n'), 0o644})
	name := "streamer-agent-" + version + "-" + platform.name
	output := filepath.Join(module, "dist")
	if err := os.MkdirAll(output, 0o755); err != nil {
		return err
	}
	temporary, err := os.CreateTemp(output, ".release-*")
	if err != nil {
		return err
	}
	defer os.Remove(temporary.Name())
	defer temporary.Close()
	extension := ".tar.gz"
	if runtime.GOOS == "windows" {
		extension = ".zip"
		err = writeZIP(temporary, name, files, builtAt)
	} else {
		err = writeTarGzip(temporary, name, files, builtAt)
	}
	if err != nil {
		return err
	}
	if _, err := temporary.Seek(0, io.SeekStart); err != nil {
		return err
	}
	hash := sha256.New()
	if _, err := io.Copy(hash, temporary); err != nil {
		return err
	}
	if err := temporary.Chmod(0o644); err != nil {
		return err
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	archive := filepath.Join(output, name+extension)
	if err := os.Rename(temporary.Name(), archive); err != nil {
		return err
	}
	checksum := fmt.Sprintf("%x  %s\n", hash.Sum(nil), filepath.Base(archive))
	if err := os.WriteFile(archive+".sha256", []byte(checksum), 0o644); err != nil {
		return err
	}
	fmt.Println(archive)
	return nil
}

func writeTarGzip(output io.Writer, name string, files []archiveFile, builtAt time.Time) error {
	compressed := gzip.NewWriter(output)
	defer compressed.Close()
	archive := tar.NewWriter(compressed)
	defer archive.Close()
	if err := archive.WriteHeader(&tar.Header{Name: name + "/", Typeflag: tar.TypeDir, Mode: 0o755, ModTime: builtAt}); err != nil {
		return err
	}
	for _, file := range files {
		header := &tar.Header{Name: name + "/" + file.name, Mode: int64(file.mode), Size: int64(len(file.data)), ModTime: builtAt}
		if err := archive.WriteHeader(header); err != nil {
			return err
		}
		if _, err := archive.Write(file.data); err != nil {
			return err
		}
	}
	if err := archive.Close(); err != nil {
		return err
	}
	return compressed.Close()
}

func writeZIP(output io.Writer, name string, files []archiveFile, builtAt time.Time) error {
	archive := zip.NewWriter(output)
	defer archive.Close()
	directory := &zip.FileHeader{Name: name + "/", Modified: builtAt}
	directory.SetMode(fs.ModeDir | 0o755)
	if _, err := archive.CreateHeader(directory); err != nil {
		return err
	}
	for _, file := range files {
		header := &zip.FileHeader{Name: name + "/" + file.name, Method: zip.Deflate, Modified: builtAt}
		header.SetMode(file.mode)
		writer, err := archive.CreateHeader(header)
		if err != nil {
			return err
		}
		if _, err := writer.Write(file.data); err != nil {
			return err
		}
	}
	return archive.Close()
}
