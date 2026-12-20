package protocol

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// ImageReference is a fully qualified, immutable Linux runtime manifest reference.
var ImageReference = regexp.MustCompile(`^([a-z0-9]+(?:[.-][a-z0-9]+)*(?::[0-9]{1,5})?)/([a-z0-9]+(?:[._-][a-z0-9]+)*(?:/[a-z0-9]+(?:[._-][a-z0-9]+)*)*)@sha256:([a-f0-9]{64})$`)

func ValidateImage(image, trustedHost string) error {
	if len(image) > 512 || !ImageReference.MatchString(image) {
		return fmt.Errorf("runtime image must be registry/repository@sha256:digest")
	}
	host := strings.SplitN(image, "/", 2)[0]
	if !strings.ContainsAny(host, ".:") && host != "localhost" {
		return fmt.Errorf("runtime registry must be a fully qualified host or host:port")
	}
	if index := strings.LastIndex(host, ":"); index >= 0 {
		port, err := strconv.Atoi(host[index+1:])
		if err != nil || port < 1 || port > 65535 {
			return fmt.Errorf("invalid registry port")
		}
	}
	if trustedHost != "" && host != trustedHost {
		return fmt.Errorf("runtime image registry is not trusted")
	}
	return nil
}
