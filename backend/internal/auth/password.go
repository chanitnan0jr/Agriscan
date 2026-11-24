// Package auth implements email/password authentication (Argon2id), invite-only
// Google OIDC, short-lived signed access tokens, and token_version-backed httpOnly refresh cookies.
package auth

import (
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"strings"

	"golang.org/x/crypto/argon2"
)

const (
	maxArgonMemory  uint32 = 128 * 1024
	maxArgonTime    uint32 = 10
	maxArgonThreads uint8  = 8
	maxArgonKeyLen         = 64
	argonVersionTag        = "v=19"

	// dummyArgon2Hash matches production cost parameters so failed logins for
	// nonexistent, disabled, or passwordless accounts incur constant-magnitude latency.
	dummyArgon2Hash = "$argon2id$v=19$m=65536,t=3,p=4$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
)

var argonSem = make(chan struct{}, 2)

func deriveArgon2id(password string, salt []byte, iterations, memory uint32, parallelism uint8, keyLen uint32) []byte {
	argonSem <- struct{}{}
	defer func() { <-argonSem }()
	return argon2.IDKey([]byte(password), salt, iterations, memory, parallelism, keyLen)
}

// VerifyPassword checks password against an Argon2id PHC hash string.
func VerifyPassword(password, encodedHash string) bool {
	rest, ok := strings.CutPrefix(encodedHash, "$argon2id$")
	parts := strings.Split(rest, "$")
	if password == "" || !ok || len(parts) != 4 || parts[0] != argonVersionTag {
		return false
	}

	var memory, iterations uint32
	var parallelism uint8
	if _, err := fmt.Sscanf(parts[1], "m=%d,t=%d,p=%d", &memory, &iterations, &parallelism); err != nil ||
		memory == 0 || memory > maxArgonMemory ||
		iterations == 0 || iterations > maxArgonTime ||
		parallelism == 0 || parallelism > maxArgonThreads {
		return false
	}

	salt, err := base64.RawStdEncoding.DecodeString(parts[2])
	if err != nil || len(salt) == 0 {
		return false
	}

	expectedKey, err := base64.RawStdEncoding.DecodeString(parts[3])
	if err != nil || len(expectedKey) == 0 || len(expectedKey) > maxArgonKeyLen {
		return false
	}

	derived := deriveArgon2id(password, salt, iterations, memory, parallelism, uint32(len(expectedKey)))
	return subtle.ConstantTimeCompare(derived, expectedKey) == 1
}
