// Package auth implements email/password authentication (Argon2id), invite-only
// Google OIDC, short-lived signed access tokens, and token_version-backed httpOnly refresh cookies.
package auth

import (
	"crypto/rand"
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

	// Production Argon2id cost (OWASP profile) for newly hashed passwords; VerifyPassword reads the cost from each hash.
	argonMemory  uint32 = 64 * 1024
	argonTime    uint32 = 3
	argonThreads uint8  = 4
	argonSaltLen        = 16
	argonKeyLen  uint32 = 32
	argonHashFmt        = "$argon2id$v=19$m=%d,t=%d,p=%d$%s$%s"

	// A temporary password is 5 groups of 4 characters from a 32-symbol alphabet: 100 bits, easy to read aloud.
	tempPasswordAlphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ" // no 0 O 1 I, so 5 random bits pick one symbol without bias
	tempPasswordGroups   = 5
	tempPasswordGroupLen = 4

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

// HashPassword returns the Argon2id PHC hash of password with a fresh random salt.
// It is CPU and memory heavy: call it outside database transactions and never while holding row locks.
func HashPassword(password string) string {
	salt := make([]byte, argonSaltLen)
	_, _ = rand.Read(salt)
	key := deriveArgon2id(password, salt, argonTime, argonMemory, argonThreads, argonKeyLen)
	return fmt.Sprintf(argonHashFmt, argonMemory, argonTime, argonThreads,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(key))
}

// NewTemporaryPassword returns a random temporary password such as "7KQ2-MXH9-4TBW-C8DP-RNZ3"
// that satisfies the password policy for the account with the given email and name.
func NewTemporaryPassword(email, name string) string {
	return temporaryPassword(email, name, randomTemporaryPassword)
}

// temporaryPassword draws from gen until the result passes the policy; a draw only fails it by
// containing the email's local part or the name by chance.
func temporaryPassword(email, name string, gen func() string) string {
	for {
		if pw := gen(); CheckPassword(pw, "", email, name) == nil {
			return pw
		}
	}
}

func randomTemporaryPassword() string {
	raw := make([]byte, tempPasswordGroups*tempPasswordGroupLen)
	_, _ = rand.Read(raw)
	var b strings.Builder
	for i, v := range raw {
		if i > 0 && i%tempPasswordGroupLen == 0 {
			b.WriteByte('-')
		}
		b.WriteByte(tempPasswordAlphabet[v&31])
	}
	return b.String()
}
