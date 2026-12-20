package agent

import (
	"fmt"
	"io"
	"os"
)

// ReadPrivateFile bounds credential reads and validates the opened file as well
// as the path. Errors deliberately omit credentials and machine-specific paths.
func ReadPrivateFile(path string, limit int64) ([]byte, error) {
	valid := func(info os.FileInfo, err error) bool {
		return err == nil && info.Mode().IsRegular() && info.Mode().Perm()&0077 == 0 && info.Size() <= limit
	}
	if !valid(os.Stat(path)) {
		return nil, fmt.Errorf("credential must be a private regular file within the size limit")
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("cannot open private credential")
	}
	defer file.Close()
	if !valid(file.Stat()) {
		return nil, fmt.Errorf("opened credential must be private, regular and bounded")
	}
	data, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, fmt.Errorf("cannot read bounded private credential")
	}
	return data, nil
}
