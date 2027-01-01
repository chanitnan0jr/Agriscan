package apidoc

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/agriscan-pro/agriscan/backend/internal/audit"
	"github.com/agriscan-pro/agriscan/backend/internal/auth"
	"github.com/agriscan-pro/agriscan/backend/internal/dashboard"
	"github.com/agriscan-pro/agriscan/backend/internal/ingestion"
	"github.com/agriscan-pro/agriscan/backend/internal/platform"
	"github.com/agriscan-pro/agriscan/backend/internal/rbac"
	"github.com/agriscan-pro/agriscan/backend/internal/samples"
	"github.com/agriscan-pro/agriscan/backend/internal/users"
	"github.com/agriscan-pro/agriscan/backend/internal/weather"
)

func get(t *testing.T, method string, signedIn bool, ifNoneMatch string) *httptest.ResponseRecorder {
	t.Helper()
	mux := http.NewServeMux()
	Register(mux)
	req := httptest.NewRequest(method, "/api/v1/openapi.json", nil)
	if signedIn {
		req = req.WithContext(rbac.WithIdentity(req.Context(), rbac.Identity{UserID: 1, Role: rbac.RoleResearcher}))
	}
	if ifNoneMatch != "" {
		req.Header.Set("If-None-Match", ifNoneMatch)
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

func TestServe(t *testing.T) {
	t.Parallel()
	first := get(t, http.MethodGet, true, "")
	tag := first.Header().Get("ETag")
	if first.Code != http.StatusOK || !bytes.Equal(first.Body.Bytes(), Spec()) ||
		first.Header().Get("Content-Type") != "application/json" ||
		first.Header().Get("Cache-Control") != "private, no-cache" ||
		!regexp.MustCompile(`^"[0-9a-f]{32}"$`).MatchString(tag) {
		t.Fatalf("200: code=%d headers=%v", first.Code, first.Header())
	}

	for _, held := range []string{tag, "W/" + tag, `"other", ` + tag, "*"} {
		if rec := get(t, http.MethodGet, true, held); rec.Code != http.StatusNotModified || rec.Body.Len() != 0 || rec.Header().Get("ETag") != tag {
			t.Errorf("If-None-Match %q: code=%d bytes=%d", held, rec.Code, rec.Body.Len())
		}
	}
	if rec := get(t, http.MethodGet, true, `"stale"`); rec.Code != http.StatusOK || rec.Body.Len() != len(Spec()) {
		t.Errorf("stale ETag: code=%d", rec.Code)
	}
	if rec := get(t, http.MethodHead, true, ""); rec.Code != http.StatusOK || rec.Body.Len() != 0 {
		t.Errorf("HEAD: code=%d bytes=%d", rec.Code, rec.Body.Len())
	}

	guest := get(t, http.MethodGet, false, tag)
	var prob platform.Problem
	if err := json.Unmarshal(guest.Body.Bytes(), &prob); err != nil || guest.Code != http.StatusUnauthorized ||
		prob.Code != "MISSING_TOKEN" || guest.Header().Get("Cache-Control") != "no-store" || guest.Header().Get("ETag") != "" {
		t.Fatalf("guest: code=%d body=%s err=%v", guest.Code, guest.Body, err)
	}
}

func TestSpec_ReturnsACopy(t *testing.T) {
	t.Parallel()
	got := Spec()
	got[0] = 'x'
	if Spec()[0] != '{' {
		t.Fatal("Spec hands out the embedded bytes")
	}
}

func document(t *testing.T) map[string]any {
	t.Helper()
	var doc map[string]any
	if err := json.Unmarshal(Spec(), &doc); err != nil {
		t.Fatalf("openapi.json is not valid JSON: %v", err)
	}
	return doc
}

func obj(v any) map[string]any { m, _ := v.(map[string]any); return m }

func list(v any) []string {
	var out []string
	items, _ := v.([]any)
	for _, item := range items {
		s, _ := item.(string)
		out = append(out, s)
	}
	return out
}

// walk calls visit for every object in the document.
func walk(v any, visit func(map[string]any)) {
	switch x := v.(type) {
	case map[string]any:
		visit(x)
		for _, child := range x {
			walk(child, visit)
		}
	case []any:
		for _, child := range x {
			walk(child, visit)
		}
	}
}

// operations returns "METHOD /path" to operation object.
func operations(t *testing.T) map[string]map[string]any {
	t.Helper()
	ops := map[string]map[string]any{}
	for path, item := range obj(document(t)["paths"]) {
		for method, op := range obj(item) {
			ops[strings.ToUpper(method)+" "+path] = obj(op)
		}
	}
	return ops
}

func TestDocument_RefsResolve(t *testing.T) {
	t.Parallel()
	doc := document(t)
	if doc["openapi"] != "3.1.0" {
		t.Fatalf("openapi = %v", doc["openapi"])
	}
	walk(doc, func(m map[string]any) {
		ref, ok := m["$ref"].(string)
		if !ok {
			return
		}
		var at any = doc
		for part := range strings.SplitSeq(strings.TrimPrefix(ref, "#/"), "/") {
			at = obj(at)[part]
		}
		if !strings.HasPrefix(ref, "#/") || at == nil {
			t.Errorf("$ref %q does not resolve", ref)
		}
	})
}

func TestDocument_BothLanguages(t *testing.T) {
	t.Parallel()
	thai := regexp.MustCompile(`\p{Thai}`)
	walk(document(t), func(m map[string]any) {
		for _, pair := range [][2]string{{"summary", "x-summary-th"}, {"description", "x-description-th"}} {
			// A string under "description" is prose; an object would be a schema property of that name.
			en, ok := m[pair[0]].(string)
			if !ok {
				continue
			}
			if th, _ := m[pair[1]].(string); en == "" || !thai.MatchString(th) {
				t.Errorf("%s %q has no %s", pair[0], en, pair[1])
			}
		}
	})
}

func TestDocument_Operations(t *testing.T) {
	t.Parallel()
	doc := document(t)
	var tags []string
	tagList, _ := doc["tags"].([]any)
	for _, tag := range tagList {
		tags = append(tags, obj(tag)["name"].(string))
	}
	ids := map[string]string{}
	for key, op := range operations(t) {
		id, _ := op["operationId"].(string)
		if other, dup := ids[id]; dup || id == "" {
			t.Errorf("%s: operationId %q empty or used by %s", key, id, other)
		}
		ids[id] = key
		if got := list(op["tags"]); len(got) != 1 || !slices.Contains(tags, got[0]) {
			t.Errorf("%s: tags %v", key, got)
		}
		access, _ := op["x-access"].(string)
		actions := list(op["x-rbac-actions"])
		if !slices.Contains([]string{"public", "refresh_cookie", "signed_in", "permission"}, access) || (access == "permission") != (len(actions) > 0) {
			t.Errorf("%s: x-access %q with actions %v", key, access, actions)
		}
		for _, action := range actions {
			if !slices.ContainsFunc([]rbac.Role{rbac.RoleResearcher, rbac.RoleAdministrator}, func(r rbac.Role) bool {
				_, ok := rbac.Resolve(r, rbac.Action(action))
				return ok
			}) {
				t.Errorf("%s: unknown action %q", key, action)
			}
		}
		for _, part := range regexp.MustCompile(`\{(\w+)\}`).FindAllStringSubmatch(key, -1) {
			if !hasPathParameter(doc, op, part[1]) {
				t.Errorf("%s: path parameter %s is not described", key, part[1])
			}
		}
	}
}

func hasPathParameter(doc, op map[string]any, name string) bool {
	params, _ := op["parameters"].([]any)
	return slices.ContainsFunc(params, func(p any) bool {
		param := obj(p)
		if ref, ok := param["$ref"].(string); ok {
			param = obj(obj(obj(doc["components"])["parameters"])[ref[strings.LastIndex(ref, "/")+1:]])
		}
		return param["in"] == "path" && param["name"] == name && param["required"] == true
	})
}

func TestDocument_ErrorResponses(t *testing.T) {
	t.Parallel()
	catalog := obj(document(t)["x-error-codes"])
	used := map[string]bool{}
	for key, op := range operations(t) {
		for status, response := range obj(op["responses"]) {
			codes := list(obj(response)["x-error-codes"])
			problem := obj(obj(obj(response)["content"])["application/problem+json"])
			if isError := status >= "400"; isError != (len(codes) > 0) || isError != (problem != nil) {
				t.Errorf("%s %s: codes %v, problem content %v", key, status, codes, problem != nil)
			}
			for _, code := range codes {
				used[code] = true
				statuses, _ := obj(catalog[code])["status"].([]any)
				n, err := strconv.Atoi(status)
				if err != nil || !slices.Contains(statuses, any(float64(n))) {
					t.Errorf("%s: %s is not listed with status %s", key, code, status)
				}
			}
		}
	}
	for code := range catalog {
		if !used[code] {
			t.Errorf("x-error-codes lists %s, which no operation returns", code)
		}
	}
}

// sourceStrings returns every string literal of the backend's non-test code, and apart from those the
// codes written literally into platform.WriteProblem calls.
func sourceStrings(t *testing.T) (literals, problemCodes map[string]bool) {
	t.Helper()
	literals, problemCodes = map[string]bool{}, map[string]bool{}
	unquote := func(e ast.Expr) (string, bool) {
		lit, ok := e.(*ast.BasicLit)
		if !ok || lit.Kind != token.STRING {
			return "", false
		}
		s, err := strconv.Unquote(lit.Value)
		return s, err == nil
	}
	collect := func(n ast.Node) bool {
		if e, ok := n.(ast.Expr); ok {
			if s, ok := unquote(e); ok {
				literals[s] = true
			}
		}
		if call, ok := n.(*ast.CallExpr); ok && len(call.Args) == 5 {
			if fun, ok := call.Fun.(*ast.SelectorExpr); ok && fun.Sel.Name == "WriteProblem" {
				if code, ok := unquote(call.Args[3]); ok {
					problemCodes[code] = true
				}
			}
		}
		return true
	}
	err := filepath.WalkDir("..", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		file, err := parser.ParseFile(token.NewFileSet(), path, nil, 0)
		if err != nil {
			return err
		}
		ast.Inspect(file, collect)
		return nil
	})
	if err != nil {
		t.Fatalf("scan backend sources: %v", err)
	}
	return literals, problemCodes
}

func TestDocument_CodesMatchTheSource(t *testing.T) {
	t.Parallel()
	doc := document(t)
	literals, problemCodes := sourceStrings(t)
	for _, catalog := range []string{"x-error-codes", "x-field-error-codes", "x-row-error-codes"} {
		for code := range obj(doc[catalog]) {
			if !literals[code] {
				t.Errorf("%s lists %s, which the code never writes", catalog, code)
			}
		}
	}
	if len(problemCodes) < 20 {
		t.Fatalf("found only %d codes in WriteProblem calls; the scan is broken", len(problemCodes))
	}
	for code := range problemCodes {
		if obj(doc["x-error-codes"])[code] == nil {
			t.Errorf("the code returns %s, which x-error-codes does not list", code)
		}
	}
}

// goTypes maps each component schema to the struct that is encoded or decoded for it.
var goTypes = map[string]any{
	"Problem": platform.Problem{}, "FieldError": platform.FieldError{},
	"Permission": rbac.Permission{}, "SessionUser": auth.User{}, "Session": auth.Session{}, "Profile": auth.Profile{}, "Account": auth.Account{},
	"LoginRequest": auth.LoginRequest{}, "UpdateAccountRequest": auth.UpdateAccountRequest{}, "ChangePasswordRequest": auth.ChangePasswordRequest{},
	"PasswordResetStatus": auth.PasswordResetStatus{}, "PasswordResetRequest": auth.PasswordResetRequest{}, "PasswordResetConfirmRequest": auth.PasswordResetConfirmRequest{},
	"User": users.User{}, "UserList": users.ListResult{}, "UserResponse": users.UserResponse{}, "IssuedUser": users.Issued{},
	"CreateUserRequest": users.CreateRequest{}, "PatchUserRequest": users.PatchRequest{},
	"AuditPerson": audit.Person{}, "AuditItem": audit.Item{}, "AuditPage": audit.Page{},
	"SampleListItem": samples.SampleListItem{}, "SampleDetail": samples.SampleDetail{}, "MycotoxinResult": samples.MycotoxinResult{},
	"ProcessLog": samples.ProcessLog{}, "SampleList": samples.ListResult{}, "StatusCounts": samples.StatusCounts{},
	"SampleLocation": samples.SampleLocation{}, "Toxin": samples.Toxin{}, "ProvinceOption": samples.ProvinceOption{},
	"SampleFilterOptions": samples.FilterOptions{}, "CreateSampleRequest": samples.CreateRequest{},
	"PatchSampleRequest": samples.PatchRequest{}, "DeleteSamplesRequest": samples.DeleteSamplesRequest{}, "ProcessStepRequest": samples.ProcessStepRequest{},
	"ProcessStepReversalRequest": samples.ProcessStepReversalRequest{},
	"PrefillRequest":             ingestion.PrefillRequest{}, "FailedRow": ingestion.FailedRow{},
	"PreviewResponse": ingestion.PreviewResponse{}, "ImportJob": ingestion.Job{},
	"ImportJobDetail": importJobDetail{}, "ImportJobPage": ingestion.JobPage{},
	"DashboardResponse": dashboard.Response{}, "DashboardSections": dashboard.Sections{}, "DateRange": dashboard.DateRange{},
	"DashboardFilterOptions": dashboard.FilterOptions{}, "KPIs": dashboard.KPIs{}, "ProvinceStat": dashboard.ProvinceStat{},
	"RegionStat": dashboard.RegionStat{}, "RegionalSection": dashboard.RegionalSection{}, "CommodityStat": dashboard.CommodityStat{},
	"CommoditiesSection": dashboard.CommoditiesSection{}, "ToxinStat": dashboard.ToxinStat{}, "ToxinsSection": dashboard.ToxinsSection{},
	"HeatmapCell": dashboard.HeatmapCell{}, "HeatmapSection": dashboard.HeatmapSection{},
	"CoContaminationSummary": dashboard.CoContaminationSummary{}, "ToxinIntersection": dashboard.ToxinIntersection{},
	"NetworkNode": dashboard.NetworkNode{}, "NetworkLink": dashboard.NetworkLink{}, "NetworkGraph": dashboard.NetworkGraph{},
	"CoContaminationSection": dashboard.CoContaminationSection{},
	"WeatherResponse":        weather.Response{}, "WeatherData": weather.Data{}, "WeatherLocation": weather.Location{},
	"WeatherSummary": weather.Summary{}, "DailyPoint": weather.DailyPoint{}, "WeatherWindow": weather.Window{},
}

// importJobDetail is what the ingestion handler streams for one job: the job, then the members of its packed report.
type importJobDetail struct {
	ingestion.Job
	UnmatchedSampleIDs []string              `json:"unmatched_sample_ids"`
	FailedRows         []ingestion.FailedRow `json:"failed_rows"`
}

// jsonFields lists the JSON names of t, promoting embedded structs, and which of them may be left out.
func jsonFields(t reflect.Type) (names, optional []string) {
	for f := range t.Fields() {
		tag, options, _ := strings.Cut(f.Tag.Get("json"), ",")
		switch {
		case tag == "-" || (!f.IsExported() && !f.Anonymous):
		case tag == "" && f.Anonymous:
			n, o := jsonFields(f.Type)
			names, optional = append(names, n...), append(optional, o...)
		case tag == "":
			names = append(names, f.Name)
		default:
			names = append(names, tag)
			if strings.Contains(options, "omit") {
				optional = append(optional, tag)
			}
		}
	}
	return names, optional
}

func TestDocument_SchemasHaveTheStructFields(t *testing.T) {
	t.Parallel()
	// These describe a JSON map, a single value or a multipart form, not a struct.
	other := []string{"Health", "ToxinInput", "TemplateColumns", "PreviewUpload", "CommitUpload"}
	schemas := obj(obj(document(t)["components"])["schemas"])
	for name := range schemas {
		if _, ok := goTypes[name]; !ok && !slices.Contains(other, name) {
			t.Errorf("schema %s is not compared with any struct", name)
		}
	}
	for name, value := range goTypes {
		want, optional := jsonFields(reflect.TypeOf(value))
		got := make([]string, 0, len(want))
		for field := range obj(obj(schemas[name])["properties"]) {
			got = append(got, field)
		}
		slices.Sort(want)
		slices.Sort(got)
		if !slices.Equal(got, want) {
			t.Errorf("schema %s has %v, %T has %v", name, got, value, want)
		}
		for _, field := range list(obj(schemas[name])["required"]) {
			if slices.Contains(optional, field) || !slices.Contains(want, field) {
				t.Errorf("schema %s requires %s, which %T may leave out", name, field, value)
			}
		}
	}
}

// Every example must use only fields its schema has, and give all the required ones.
func TestDocument_Examples(t *testing.T) {
	t.Parallel()
	doc := document(t)
	schemas := obj(obj(doc["components"])["schemas"])
	walk(doc["paths"], func(m map[string]any) {
		ref, _ := obj(m["schema"])["$ref"].(string)
		if example := obj(m["example"]); ref != "" && example != nil {
			checkExample(t, schemas, ref, example)
		}
	})
}

func checkExample(t *testing.T, schemas map[string]any, ref string, example map[string]any) {
	t.Helper()
	name := ref[strings.LastIndex(ref, "/")+1:]
	properties := obj(obj(schemas[name])["properties"])
	for _, field := range list(obj(schemas[name])["required"]) {
		if _, ok := example[field]; !ok {
			t.Errorf("example of %s lacks %s", name, field)
		}
	}
	for field, value := range example {
		property := obj(properties[field])
		if property == nil {
			t.Errorf("example of %s has unknown field %s", name, field)
			continue
		}
		if items := obj(property["items"]); items != nil {
			property, value = items, firstOf(value)
		}
		if nested, _ := property["$ref"].(string); nested != "" && obj(value) != nil && obj(schemas[nested[strings.LastIndex(nested, "/")+1:]])["properties"] != nil {
			checkExample(t, schemas, nested, obj(value))
		}
	}
}

func firstOf(v any) any {
	if items, ok := v.([]any); ok && len(items) > 0 {
		return items[0]
	}
	return nil
}

func TestDocument_ExamplesUseInventedData(t *testing.T) {
	t.Parallel()
	for _, address := range regexp.MustCompile(`[\w.+-]+@[\w.-]+\.\w+`).FindAllString(string(Spec()), -1) {
		if !strings.HasSuffix(address, "@example.test") {
			t.Errorf("example address %s is not under example.test", address)
		}
	}
}

// typeNames maps a Go struct back to its schema, plus the one scalar that has a schema of its own.
func typeNames() map[reflect.Type]string {
	names := map[reflect.Type]string{reflect.TypeFor[samples.ToxinInput](): "ToxinInput"}
	for name, value := range goTypes {
		names[reflect.TypeOf(value)] = name
	}
	return names
}

// splitNull returns the schema without its null alternative, and whether it had one.
func splitNull(schema map[string]any) (map[string]any, bool) {
	if anyOf, ok := schema["anyOf"].([]any); ok && len(anyOf) == 2 && obj(anyOf[1])["type"] == "null" {
		return obj(anyOf[0]), true
	}
	if types := list(schema["type"]); len(types) == 2 && types[1] == "null" {
		return map[string]any{"type": types[0], "items": schema["items"], "additionalProperties": schema["additionalProperties"], "format": schema["format"]}, true
	}
	return schema, false
}

// checkType compares a property schema with the Go type it is encoded from or decoded into.
func checkType(t *testing.T, names map[reflect.Type]string, at string, schema map[string]any, goType reflect.Type, nullable bool) {
	t.Helper()
	if goType.Kind() == reflect.Pointer {
		goType, nullable = goType.Elem(), true
	}
	schema, documented := splitNull(schema)
	if documented != nullable {
		t.Errorf("%s: null allowed by the document %v, by the code %v (%s)", at, documented, nullable, goType)
	}
	ref, _ := schema["$ref"].(string)
	want := ""
	switch {
	case names[goType] != "":
		if ref != "#/components/schemas/"+names[goType] {
			t.Errorf("%s: $ref %q, want %s", at, ref, names[goType])
		}
		return
	case goType == reflect.TypeFor[time.Time]():
		want = "string"
		if schema["format"] != "date-time" {
			t.Errorf("%s: format %v, want date-time", at, schema["format"])
		}
	case goType == reflect.TypeFor[json.RawMessage]() || goType.Kind() == reflect.Interface:
		want = "object"
	case goType.Kind() == reflect.Slice:
		want = "array"
		checkType(t, names, at+"[]", obj(schema["items"]), goType.Elem(), false)
	case goType.Kind() == reflect.Map:
		want = "object"
		if goType.Elem().Kind() != reflect.Interface {
			checkType(t, names, at+"{}", obj(schema["additionalProperties"]), goType.Elem(), false)
		}
	case goType.Kind() == reflect.Bool:
		want = "boolean"
	case goType.Kind() == reflect.String:
		want = "string"
	case goType.Kind() >= reflect.Int && goType.Kind() <= reflect.Uint64:
		want = "integer"
	case goType.Kind() == reflect.Float32 || goType.Kind() == reflect.Float64:
		want = "number"
	}
	if want == "" || schema["type"] != want {
		t.Errorf("%s: type %v, the code has %s", at, schema["type"], goType)
	}
}

// patchRefusesNull asks the sample patch itself whether a member may be null.
func patchRefusesNull(t *testing.T, field string) bool {
	t.Helper()
	var req samples.PatchRequest
	if err := json.Unmarshal([]byte(`{"`+field+`":null}`), &req); err != nil {
		t.Fatalf("decode %s: %v", field, err)
	}
	_, err := req.Normalize()
	invalid, ok := errors.AsType[*samples.InvalidError](err)
	return ok && slices.ContainsFunc(invalid.Issues, func(i samples.FieldIssue) bool {
		return i.Field == field && i.Code == "MISSING_REQUIRED_FIELD"
	})
}

func TestDocument_SchemasHaveTheStructTypes(t *testing.T) {
	t.Parallel()
	names := typeNames()
	schemas := obj(obj(document(t)["components"])["schemas"])
	for name, value := range goTypes {
		properties := obj(obj(schemas[name])["properties"])
		for f := range reflect.TypeOf(value).Fields() {
			checkField(t, names, name, properties, f)
		}
	}
}

func checkField(t *testing.T, names map[reflect.Type]string, schema string, properties map[string]any, f reflect.StructField) {
	t.Helper()
	tag, _, _ := strings.Cut(f.Tag.Get("json"), ",")
	switch {
	case tag == "" && f.Anonymous:
		for embedded := range f.Type.Fields() {
			checkField(t, names, schema, properties, embedded)
		}
	case tag == "-" || !f.IsExported():
	default:
		goType, nullable := f.Type, false
		if goType.Kind() == reflect.Struct && names[goType] == "" {
			if value, ok := goType.FieldByName("Value"); ok { // samples.Field[T]
				goType, nullable = value.Type.Elem(), !patchRefusesNull(t, tag)
			}
		}
		checkType(t, names, schema+"."+tag, obj(properties[tag]), goType, nullable)
	}
}

// integerConstants reads "package.name" for every integer literal constant of the backend.
func integerConstants(t *testing.T) map[string]int {
	t.Helper()
	found := map[string]int{}
	collect := func(pkg string, spec *ast.ValueSpec) {
		for i, value := range spec.Values {
			if lit, ok := value.(*ast.BasicLit); ok && lit.Kind == token.INT {
				if n, err := strconv.Atoi(lit.Value); err == nil {
					found[pkg+"."+spec.Names[i].Name] = n
				}
			}
		}
	}
	err := filepath.WalkDir("..", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		file, err := parser.ParseFile(token.NewFileSet(), path, nil, 0)
		if err != nil {
			return err
		}
		ast.Inspect(file, func(n ast.Node) bool {
			if spec, ok := n.(*ast.ValueSpec); ok {
				collect(file.Name.Name, spec)
			}
			return true
		})
		return nil
	})
	if err != nil {
		t.Fatalf("scan backend constants: %v", err)
	}
	return found
}

// limits lists every bound and default in the document as "where keyword" with its value.
func limits(doc map[string]any) map[string][]string {
	found := map[string][]string{}
	add := func(where string, schema map[string]any) {
		for _, keyword := range []string{"minLength", "maxLength", "maximum", "maxItems", "default"} {
			if v, ok := schema[keyword]; ok {
				found[where+" "+keyword] = append(found[where+" "+keyword], fmt.Sprint(v))
			}
		}
	}
	for name, schema := range obj(obj(doc["components"])["schemas"]) {
		for field, property := range obj(obj(schema)["properties"]) {
			add(name+"."+field, obj(property))
		}
	}
	parameters := func(prefix string, node any) {
		walk(node, func(m map[string]any) {
			if name, ok := m["name"].(string); ok && m["in"] != nil {
				add(prefix+"parameter "+name, obj(m["schema"]))
			}
		})
	}
	parameters("", doc["components"])
	for path, methods := range obj(doc["paths"]) {
		prefix := ""
		if path == "/api/v1/audit-logs" || path == "/api/v1/imports" { // each has a page size of its own
			prefix = path + " "
		}
		parameters(prefix, methods)
	}
	return found
}

func TestDocument_LimitsMatchTheConstants(t *testing.T) {
	t.Parallel()
	constants := integerConstants(t)
	want := map[string]string{}
	bound := func(constant string, places ...string) {
		n, ok := constants[constant]
		if !ok {
			t.Errorf("constant %s no longer exists", constant)
		}
		for _, place := range places {
			want[place] = strconv.Itoa(n)
		}
	}
	bound("samples.MaxSampleIDLen", "CreateSampleRequest.sample_id maxLength", "parameter sample_id maxLength")
	bound("samples.MaxLabelLen",
		"CreateSampleRequest.sub_type maxLength", "CreateSampleRequest.region maxLength", "CreateSampleRequest.province maxLength", "CreateSampleRequest.district maxLength",
		"PatchSampleRequest.sub_type maxLength", "PatchSampleRequest.region maxLength", "PatchSampleRequest.province maxLength", "PatchSampleRequest.district maxLength")
	bound("samples.MaxCollectedByLen", "CreateSampleRequest.collected_by maxLength", "PatchSampleRequest.collected_by maxLength")
	bound("samples.MaxAdditionalLen", "CreateSampleRequest.additional_info maxLength", "PatchSampleRequest.additional_info maxLength")
	bound("samples.MaxTestIDLen", "ProcessStepRequest.test_id maxLength")
	bound("samples.MaxNotesLen", "ProcessStepRequest.notes maxLength", "ProcessStepReversalRequest.reason maxLength")
	bound("samples.MaxPerformedByLen", "ProcessStepRequest.performed_by maxLength")
	bound("samples.DefaultMaxFilterValues", "parameter region maxItems", "parameter province maxItems", "parameter sub_type maxItems")
	bound("samples.DefaultMaxDelete", "DeleteSamplesRequest.sample_ids maxItems")
	bound("auth.MaxNameLen", "UpdateAccountRequest.name maxLength", "CreateUserRequest.name maxLength", "PatchUserRequest.name maxLength")
	bound("auth.MinPasswordLen", "ChangePasswordRequest.new_password minLength", "PasswordResetConfirmRequest.new_password minLength")
	bound("auth.MaxPasswordLen", "ChangePasswordRequest.new_password maxLength", "PasswordResetConfirmRequest.new_password maxLength")
	bound("users.maxEmailLen", "CreateUserRequest.email maxLength", "PatchUserRequest.email maxLength")
	bound("audit.maxIDLength", "/api/v1/audit-logs parameter resource_id maxLength")
	bound("audit.defaultLimit", "/api/v1/audit-logs parameter limit default")
	bound("audit.maxLimit", "/api/v1/audit-logs parameter limit maximum")
	bound("ingestion.defaultJobPage", "/api/v1/imports parameter limit default")
	bound("ingestion.maxJobPage", "/api/v1/imports parameter limit maximum")
	bound("ingestion.maxTemplateIDs", "PrefillRequest.sample_ids maxItems")
	bound("export.defaultMaxSampleIDs", "parameter sample_id maxItems")
	// The services write these as literals.
	want["parameter page default"] = "1"
	want["parameter page_size default"] = "25"
	want["parameter page_size maximum"] = "100"
	want["parameter sort default"] = "received_at_desc"

	got := limits(document(t))
	for place, values := range got {
		for _, value := range values {
			if value != want[place] {
				t.Errorf("%s is %s in the document, want %q", place, value, want[place])
			}
		}
	}
	for place := range want {
		if got[place] == nil {
			t.Errorf("%s is not in the document", place)
		}
	}
}

// declaredAuditActions reads the Action constants of catalog.go, the same source the catalog test uses.
func declaredAuditActions(t *testing.T) []string {
	t.Helper()
	file, err := parser.ParseFile(token.NewFileSet(), "../audit/catalog.go", nil, 0)
	if err != nil {
		t.Fatalf("parse catalog.go: %v", err)
	}
	var out []string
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
				out = append(out, name)
			}
		}
		return true
	})
	if len(out) < 20 {
		t.Fatalf("found only %d audit actions; the scan is broken", len(out))
	}
	return out
}

func TestDocument_AuditActionsMatchTheCatalog(t *testing.T) {
	t.Parallel()
	action := obj(obj(obj(obj(obj(document(t)["components"])["schemas"])["AuditItem"])["properties"])["action"])
	declared := declaredAuditActions(t)
	slices.Sort(declared)
	for _, field := range []string{"description", "x-description-th"} {
		listed := regexp.MustCompile(`[a-z]+\.[a-z_]+`).FindAllString(action[field].(string), -1)
		slices.Sort(listed)
		if !slices.Equal(listed, declared) {
			t.Errorf("AuditItem.action %s names\n%q, the catalog writes\n%q", field, listed, declared)
		}
	}
}
