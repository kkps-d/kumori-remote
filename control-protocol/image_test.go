package protocol

import (
	"strings"
	"testing"
)

func TestTrustedImageContract(t *testing.T) {
	valid := "registry.example:5443/kumori/game@sha256:" + strings.Repeat("a", 64)
	if err := ValidateImage(valid, "registry.example:5443"); err != nil {
		t.Fatal(err)
	}
	for _, image := range []string{"kumori/game:dev", "registry.example/game:latest", valid + "x", strings.Replace(valid, "sha256:", "sha512:", 1), strings.Replace(valid, "/kumori/", "/../", 1), "https://" + valid, strings.Replace(valid, "registry.example:5443", "evil.example", 1)} {
		if ValidateImage(image, "registry.example:5443") == nil {
			t.Fatalf("accepted %q", image)
		}
	}
}
