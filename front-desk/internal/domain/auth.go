package domain

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"golang.org/x/crypto/argon2"
	"regexp"
	"strings"
	"unicode/utf16"
)

var usernamePattern = regexp.MustCompile(`^[a-z0-9_][a-z0-9_.-]{2,31}$`)

func Username(value string) (string, error) {
	value = strings.ToLower(value)
	if !usernamePattern.MatchString(value) {
		return "", fmt.Errorf("username must contain 3–32 letters, numbers, dots, hyphens or underscores")
	}
	return value, nil
}
func HashPassword(password string) (string, error) {
	if PasswordLength(password) < 12 || PasswordLength(password) > 128 {
		return "", fmt.Errorf("password must contain 12–128 characters")
	}
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	hash := argon2.IDKey([]byte(password), salt, 3, 64*1024, 4, 32)
	return "argon2id$v=19$m=65536,t=3,p=4$" + base64.RawStdEncoding.EncodeToString(salt) + "$" + base64.RawStdEncoding.EncodeToString(hash), nil
}
func VerifyPassword(encoded, password string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 5 || parts[0] != "argon2id" || parts[1] != "v=19" || parts[2] != "m=65536,t=3,p=4" {
		return false
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[3])
	if err != nil || len(salt) != 16 {
		return false
	}
	want, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil || len(want) != 32 {
		return false
	}
	got := argon2.IDKey([]byte(password), salt, 3, 64*1024, 4, 32)
	return subtle.ConstantTimeCompare(got, want) == 1
}
func Secret() (string, error) {
	data := make([]byte, 32)
	if _, err := rand.Read(data); err != nil {
		return "", err
	}
	return hex.EncodeToString(data), nil
}
func Digest(secret string) string {
	sum := sha256.Sum256([]byte(secret))
	return hex.EncodeToString(sum[:])
}
func Terminal(state string) bool { return state == "stopped" || state == "failed" }

// The predecessor counted UTF-16 code units for password length.
func PasswordLength(value string) int { return len(utf16.Encode([]rune(value))) }
