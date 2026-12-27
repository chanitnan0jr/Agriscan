package audit

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// declaredActions reads the Action constants of catalog.go.
func declaredActions(t *testing.T) []Action {
	t.Helper()
	file, err := parser.ParseFile(token.NewFileSet(), "catalog.go", nil, 0)
	if err != nil {
		t.Fatalf("parse catalog.go: %v", err)
	}
	var out []Action
	ast.Inspect(file, func(n ast.Node) bool {
		spec, ok := n.(*ast.ValueSpec)
		if !ok {
			return true
		}
		if typ, ok := spec.Type.(*ast.Ident); ok && typ.Name == "Action" {
			for _, v := range spec.Values {
				name, err := strconv.Unquote(v.(*ast.BasicLit).Value)
				if err != nil {
					t.Fatalf("unquote: %v", err)
				}
				out = append(out, Action(name))
			}
		}
		return true
	})
	return out
}

func TestCatalogCoversEveryDeclaredAction(t *testing.T) {
	t.Parallel()
	declared := declaredActions(t)
	if len(declared) != len(catalog) {
		t.Errorf("%d actions declared, %d in the catalog", len(declared), len(catalog))
	}
	for _, a := range declared {
		if _, ok := catalog[a]; !ok {
			t.Errorf("%s is declared but not in the catalog", a)
		}
	}
}

// TestOnlyThisPackageInsertsAuditRows fails when code goes around the writer, which is what checks the action.
func TestOnlyThisPackageInsertsAuditRows(t *testing.T) {
	t.Parallel()
	bypass := regexp.MustCompile(`(?i)INSERT\s+INTO\s+audit_logs`)
	seen := 0
	err := filepath.WalkDir("../..", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") ||
			strings.HasPrefix(filepath.ToSlash(path), "../../internal/audit/") {
			return err
		}
		src, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		seen++
		if bypass.Match(src) {
			t.Errorf("%s writes audit rows around internal/audit", path)
		}
		return nil
	})
	if err != nil || seen < 20 {
		t.Fatalf("scanned %d files: %v", seen, err)
	}
}

func TestGroupOfAndActionsIn(t *testing.T) {
	t.Parallel()
	if groupOf(SignOut) != GroupSignIn || groupOf(AccountGoogleLinked) != GroupAccount || groupOf("something.new") != GroupOther {
		t.Error("groupOf")
	}
	if groupOf(SampleProcessStepBack) != GroupSample {
		t.Errorf("process step back group = %q", groupOf(SampleProcessStepBack))
	}
	got, ok := actionsIn([]string{"export", "user", "export"})
	want := []string{"sample.export_records", "user.create", "user.delete", "user.reset_password", "user.update"}
	if !ok || !slices.Equal(got, want) {
		t.Errorf("actionsIn = %v %v", got, ok)
	}
	for _, bad := range [][]string{{"other"}, {"user", "nope"}, {""}} {
		if _, ok := actionsIn(bad); ok {
			t.Errorf("actionsIn(%q) accepted", bad)
		}
	}
}
