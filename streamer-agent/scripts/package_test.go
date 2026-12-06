package main

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"errors"
	"io"
	"io/fs"
	"path"
	"testing"
	"time"
)

func TestNativeReleasePlatforms(t *testing.T) {
	for _, test := range []struct {
		name, system, architecture, osRelease, target string
	}{
		{"Ubuntu baseline", "linux", "amd64", "ID=ubuntu\nVERSION_ID=\"26.04\"\n", "x86_64-unknown-linux-gnu"},
		{"Windows MSVC", "windows", "amd64", "", "x86_64-pc-windows-msvc"},
		{"Older Ubuntu", "linux", "amd64", "ID=ubuntu\nVERSION_ID=\"24.04\"\n", ""},
		{"Other Linux", "linux", "amd64", "ID=debian\nVERSION_ID=\"26.04\"\n", ""},
		{"ARM", "linux", "arm64", "ID=ubuntu\nVERSION_ID=\"26.04\"\n", ""},
		{"macOS", "darwin", "amd64", "", ""},
	} {
		t.Run(test.name, func(t *testing.T) {
			platform, err := platformFor(test.system, test.architecture, test.osRelease)
			if test.target == "" {
				if err == nil {
					t.Fatal("unsupported release platform was accepted")
				}
				return
			}
			if err != nil || platform.target != test.target {
				t.Fatalf("platform = %+v, error = %v", platform, err)
			}
		})
	}
}

func TestReleaseLabelsCannotEscapeArchivePaths(t *testing.T) {
	for _, version := range []string{"", "../outside", "1.2.3/../outside", "0.1.0\n", "0.1.0\r", "bad value", "0.1.0-", "0.1.0-alpha/1"} {
		if releaseLabel.MatchString(version) {
			t.Errorf("unsafe release label accepted: %q", version)
		}
	}
	for _, version := range []string{"0.1.0", "0.1.0-alpha.1", "0.1.0-dev.ab12cd"} {
		if !releaseLabel.MatchString(version) {
			t.Errorf("valid release label rejected: %q", version)
		}
	}
}

func TestReleaseArchivesPreserveContentsAndPermissions(t *testing.T) {
	const name = "streamer-agent-0.1.0-test"
	builtAt := time.Date(2026, 12, 6, 0, 0, 0, 0, time.UTC)
	files := []archiveFile{
		{"streamer-agent", []byte{0, 1, 2, 255}, 0o755},
		{"streamer-agent.example.toml", []byte("[direct]\n"), 0o644},
		{"README.md", []byte("Runtime instructions\n"), 0o644},
		{"KNOWN-ISSUES.md", []byte("Known issues\n"), 0o644},
		{"release.json", []byte("{\"version\":\"0.1.0-test\"}\n"), 0o644},
	}
	for _, format := range []string{"tar.gz", "zip"} {
		t.Run(format, func(t *testing.T) {
			var output bytes.Buffer
			found := make(map[string]archiveFile)
			if format == "tar.gz" {
				if err := writeTarGzip(&output, name, files, builtAt); err != nil {
					t.Fatal(err)
				}
				compressed, err := gzip.NewReader(&output)
				if err != nil {
					t.Fatal(err)
				}
				defer compressed.Close()
				archive := tar.NewReader(compressed)
				for {
					header, err := archive.Next()
					if errors.Is(err, io.EOF) {
						break
					}
					if err != nil {
						t.Fatal(err)
					}
					if header.FileInfo().IsDir() {
						continue
					}
					data, err := io.ReadAll(archive)
					if err != nil {
						t.Fatal(err)
					}
					found[header.Name] = archiveFile{header.Name, data, fs.FileMode(header.Mode)}
				}
			} else {
				if err := writeZIP(&output, name, files, builtAt); err != nil {
					t.Fatal(err)
				}
				archive, err := zip.NewReader(bytes.NewReader(output.Bytes()), int64(output.Len()))
				if err != nil {
					t.Fatal(err)
				}
				for _, file := range archive.File {
					if file.FileInfo().IsDir() {
						continue
					}
					reader, err := file.Open()
					if err != nil {
						t.Fatal(err)
					}
					data, err := io.ReadAll(reader)
					reader.Close()
					if err != nil {
						t.Fatal(err)
					}
					found[file.Name] = archiveFile{file.Name, data, file.Mode()}
				}
			}
			if len(found) != len(files) {
				t.Fatalf("archive contains %d files, want %d", len(found), len(files))
			}
			for _, expected := range files {
				actual, ok := found[path.Join(name, expected.name)]
				if !ok || !bytes.Equal(actual.data, expected.data) || actual.mode.Perm() != expected.mode.Perm() {
					t.Errorf("archive file %q has unexpected content or permissions: %+v", expected.name, actual)
				}
			}
		})
	}
}

type failingWriter struct{}

func (failingWriter) Write([]byte) (int, error) {
	return 0, io.ErrClosedPipe
}

func TestArchiveOutputErrorsAreReported(t *testing.T) {
	files := []archiveFile{{"streamer-agent", []byte("binary"), 0o755}}
	if err := writeTarGzip(failingWriter{}, "release", files, time.Now()); err == nil {
		t.Error("tar.gz output failure was ignored")
	}
	if err := writeZIP(failingWriter{}, "release", files, time.Now()); err == nil {
		t.Error("zip output failure was ignored")
	}
}
