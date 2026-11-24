package auth

import (
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"strings"
	"testing"

	"golang.org/x/crypto/argon2"
)

func testHashPassword(t *testing.T, password string) string {
	t.Helper()
	var salt [16]byte
	_, _ = rand.Read(salt[:])
	key := deriveArgon2id(password, salt[:], 3, 64*1024, 4, 32)
	return fmt.Sprintf("$argon2id$v=%d$m=65536,t=3,p=4$%s$%s",
		argon2.Version,
		base64.RawStdEncoding.EncodeToString(salt[:]),
		base64.RawStdEncoding.EncodeToString(key),
	)
}

func TestPasswordHashAndVerify(t *testing.T) {
	t.Parallel()

	hash1 := testHashPassword(t, "CorrectHorseBatteryStaple!")
	hash2 := testHashPassword(t, "CorrectHorseBatteryStaple!")
	if !strings.HasPrefix(hash1, "$argon2id$v=19$m=65536,t=3,p=4$") || hash1 == hash2 {
		t.Fatalf("expected standard Argon2id PHC prefix with unique random salt: h1=%q h2=%q", hash1, hash2)
	}

	tests := []struct {
		name      string
		password  string
		encoded   string
		wantValid bool
	}{
		{"argon2id valid", "CorrectHorseBatteryStaple!", hash1, true},
		{"argon2id wrong password", "WrongPassword", hash1, false},
		{"empty password", "", hash1, false},
		{"empty hash", "secret", "", false},
		{"unknown algorithm", "secret", "bcrypt$12$abc", false},
		{"malformed parts", "secret", "$argon2id$v=19$m=65536", false},
		{"wrong version", "secret", "$argon2id$v=18$m=65536,t=3,p=4$c2FsdA$aGFzaA", false},
		{"trailing garbage version", "secret", "$argon2id$v=19x$m=65536,t=3,p=4$c2FsdA$aGFzaA", false},
		{"unparseable params", "secret", "$argon2id$v=19$badparams$c2FsdA$aGFzaA", false},
		{"zero memory", "secret", "$argon2id$v=19$m=0,t=3,p=4$c2FsdA$aGFzaA", false},
		{"excessive memory", "secret", "$argon2id$v=19$m=131073,t=3,p=4$c2FsdA$aGFzaA", false},
		{"zero iterations", "secret", "$argon2id$v=19$m=65536,t=0,p=4$c2FsdA$aGFzaA", false},
		{"excessive iterations", "secret", "$argon2id$v=19$m=65536,t=11,p=4$c2FsdA$aGFzaA", false},
		{"zero parallelism", "secret", "$argon2id$v=19$m=65536,t=3,p=0$c2FsdA$aGFzaA", false},
		{"excessive parallelism", "secret", "$argon2id$v=19$m=65536,t=3,p=9$c2FsdA$aGFzaA", false},
		{"bad base64 salt", "secret", "$argon2id$v=19$m=65536,t=3,p=4$***$aGFzaA", false},
		{"empty salt", "secret", "$argon2id$v=19$m=65536,t=3,p=4$$aGFzaA", false},
		{"bad base64 key", "secret", "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$***", false},
		{"empty key", "secret", "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$", false},
		{"excessive key length", "secret", "$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$" + strings.Repeat("A", 88), false},
		{"dummy hash constant returns false", "any-password", dummyArgon2Hash, false},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			if valid := VerifyPassword(tc.password, tc.encoded); valid != tc.wantValid {
				t.Fatalf("got %v, want %v", valid, tc.wantValid)
			}
		})
	}
}
