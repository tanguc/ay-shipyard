// fake ay-gateway for the first-run tests: enough of the management API for
// ay login to pin an account, and sign-ins that write a credential without
// asking anybody. $STUB_STATE/signed-in ends the wait for the browser.
package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"gopkg.in/yaml.v3"
)

var Version = "dev"

const hashPrefix = "$2a$10$"

type server struct {
	mu     sync.Mutex
	path   string
	config map[string]any
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, "fake gateway:", err)
	os.Exit(1)
}

func main() {
	path, login, host := "", "", ""
	for i := 1; i < len(os.Args); i++ {
		switch a := os.Args[i]; a {
		case "-h", "--help":
			fmt.Printf("ay-gateway Version: %s, Commit: fake, BuiltAt: unknown\n", Version)
			return
		case "-config", "--config", "-copilot-host":
			i++
			if a == "-copilot-host" {
				host = os.Args[i]
			} else {
				path = os.Args[i]
			}
		case "-claude-login", "-codex-login", "-copilot-login":
			login = strings.Trim(strings.TrimSuffix(a, "-login"), "-")
		}
	}
	s := &server{path: path}
	data, err := os.ReadFile(path)
	if err != nil {
		fail(err)
	}
	if err := yaml.Unmarshal(data, &s.config); err != nil {
		fail(err)
	}
	if login != "" {
		signIn(s.str("oauth", "auth-dir"), login, host)
		return
	}
	// launchd would not end it with the terminal of the install
	signal.Ignore(syscall.SIGHUP)
	s.hashSecret()
	http.HandleFunc("/", s.serve)
	fail(http.ListenAndServe("127.0.0.1:"+fmt.Sprint(s.get("server", "port")), nil))
}

func signIn(dir, provider, host string) {
	name, body := "claude-101e96cf-jane@acme.example.json", `{"type":"claude","email":"jane@acme.example","organization_uuid":"org-one","access_token":"fake-a","refresh_token":"fake-r"}`
	switch provider {
	case "codex":
		name, body = "codex-jane@acme.example.json", `{"type":"codex","email":"jane@acme.example"}`
	case "copilot":
		name, body = "copilot-1.json", `{"type":"copilot","username":"jane","github_host":"`+host+`"}`
		if host != "github.com" {
			name = "copilot-" + strings.TrimSuffix(host, ".ghe.com") + "-1.json"
		}
		fmt.Printf("Open https://%s/login/device and enter Copilot device code: ABCD-1234\n", host)
	}
	if provider != "copilot" {
		fmt.Println("https://example.com/authorize?state=fake")
	}
	marker := filepath.Join(os.Getenv("STUB_STATE"), "signed-in")
	for i := 0; i < 600; i++ {
		if _, err := os.Stat(marker); err == nil {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if strings.HasPrefix(dir, "~/") {
		dir = os.Getenv("HOME") + dir[1:]
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		fail(err)
	}
	if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o600); err != nil {
		fail(err)
	}
}

func walk(m map[string]any, parts []string) (any, bool) {
	var cur any = m
	for _, p := range parts {
		mm, ok := cur.(map[string]any)
		if !ok {
			return nil, false
		}
		if cur, ok = mm[p]; !ok {
			return nil, false
		}
	}
	return cur, true
}

func (s *server) get(parts ...string) any {
	v, _ := walk(s.config, parts)
	return v
}

func (s *server) str(section, key string) string {
	v, _ := s.get(section, key).(string)
	return v
}

func hash(v string) string {
	sum := sha256.Sum256([]byte(v))
	return (hashPrefix + hex.EncodeToString(sum[:]))[:60]
}

func (s *server) etag() string {
	data, _ := json.Marshal(s.config)
	return `"` + hash(string(data))[8:24] + `"`
}

func (s *server) save() {
	data, err := yaml.Marshal(s.config)
	if err == nil {
		err = os.WriteFile(s.path, data, 0o600)
	}
	if err != nil {
		fail(err)
	}
}

// the management key, wherever the config has it
func secret(m map[string]any) (map[string]any, string) {
	for k, v := range m {
		if s, ok := v.(string); ok && k == "secret-key" {
			return m, s
		}
		if sub, ok := v.(map[string]any); ok {
			if in, s := secret(sub); in != nil {
				return in, s
			}
		}
	}
	return nil, ""
}

// like the real gateway: a plain key becomes its hash at start, on its line
func (s *server) hashSecret() {
	in, key := secret(s.config)
	if in == nil || key == "" || strings.HasPrefix(key, "$2") {
		return
	}
	data, _ := os.ReadFile(s.path)
	in["secret-key"] = hash(key)
	os.WriteFile(s.path, []byte(strings.Replace(string(data), key, hash(key), 1)), 0o600)
}

func reply(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func merge(dst, src map[string]any) {
	for k, v := range src {
		sm, ok := v.(map[string]any)
		dm, has := dst[k].(map[string]any)
		if ok && has {
			merge(dm, sm)
			continue
		}
		dst[k] = v
	}
}

var models = map[string][]string{
	"codex":   {"gpt-6-luna", "gpt-5.6-luna"},
	"copilot": {"copilot/claude-opus-5.5", "copilot/claude-sonnet-5.5", "copilot/claude-haiku-5.5"},
}

var claudeIDs = []string{"claude-opus-5-6", "claude-opus-5-5", "claude-sonnet-5-6", "claude-sonnet-5-5", "claude-haiku-5-5"}

// like the real gateway: an alias takes the place of the model unless it forks
func (s *server) claudeModels(name string) []string {
	dir := s.str("oauth", "auth-dir")
	if strings.HasPrefix(dir, "~/") {
		dir = os.Getenv("HOME") + dir[1:]
	}
	data, err := os.ReadFile(filepath.Join(dir, filepath.Base(name)))
	if err != nil {
		return nil
	}
	var cred struct {
		Aliases []struct {
			Name, Alias string
			Fork        bool
		} `json:"model_aliases"`
	}
	json.Unmarshal(data, &cred)
	var out []string
	for _, id := range claudeIDs {
		aliased, forked := false, false
		for _, a := range cred.Aliases {
			if a.Name == id {
				aliased, forked = true, forked || a.Fork
				out = append(out, a.Alias)
			}
		}
		if !aliased || forked {
			out = append(out, id)
		}
	}
	return out
}

func list(ids []string) map[string]any {
	out := []map[string]string{}
	for _, id := range ids {
		out = append(out, map[string]string{"id": id})
	}
	return map[string]any{"models": out}
}

func (s *server) serve(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	auth := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if r.URL.Path == "/v1/models" {
		keys, _ := s.get("access", "api-keys").([]any)
		for _, k := range keys {
			if auth == k {
				reply(w, 200, map[string]any{"object": "list", "data": []map[string]string{{"id": "fake-model", "owned_by": "fake-" + Version}}})
				return
			}
		}
		reply(w, 401, map[string]string{"error": "unauthorized"})
		return
	}
	if _, key := secret(s.config); key == "" || hash(auth) != key {
		reply(w, 401, map[string]string{"error": "invalid management key"})
		return
	}
	const config = "/v8/management/config"
	switch p := r.URL.Path; {
	case p == "/v0/management/config":
		reply(w, 200, s.config)
	case p == "/v0/management/plugins":
		on, _ := s.get("plugins", "configs", "account-scope", "enabled").(bool)
		reply(w, 200, map[string]any{"plugins_enabled": true, "plugins": []map[string]any{{
			"id": "account-scope", "path": "/plugins/account-scope.dylib", "configured": true, "registered": on,
			"enabled": on, "effective_enabled": on, "metadata": map[string]any{"version": "0.3.0"}}}})
	case p == config || strings.HasPrefix(p, config+"/"):
		s.configRoute(w, r, strings.FieldsFunc(strings.TrimPrefix(p, config), func(c rune) bool { return c == '/' }))
	case p == "/v8/management/credentials/models":
		name := r.URL.Query().Get("name")
		provider, _, _ := strings.Cut(name, "-")
		if provider == "claude" {
			reply(w, 200, list(s.claudeModels(name)))
			return
		}
		reply(w, 200, list(models[provider]))
	case strings.HasPrefix(p, "/v8/management/routing/model-definitions/"):
		reply(w, 200, list(nil))
	default:
		http.NotFound(w, r)
	}
}

func (s *server) configRoute(w http.ResponseWriter, r *http.Request, parts []string) {
	w.Header().Set("ETag", s.etag())
	if r.Method == http.MethodGet {
		v, ok := walk(s.config, parts)
		if !ok {
			reply(w, 404, map[string]string{"error": "not_found"})
			return
		}
		reply(w, 200, v)
		return
	}
	if m := r.Header.Get("If-Match"); m != "" && m != s.etag() {
		reply(w, 412, map[string]string{"error": "precondition_failed"})
		return
	}
	var body any
	if r.Method != http.MethodDelete {
		json.NewDecoder(r.Body).Decode(&body)
	}
	for i := len(parts) - 1; i >= 0 && r.Method != http.MethodDelete; i-- {
		body = map[string]any{parts[i]: body}
	}
	switch r.Method {
	case http.MethodPatch:
		merge(s.config, body.(map[string]any))
	case http.MethodPut, http.MethodDelete:
		if len(parts) == 0 {
			reply(w, 400, map[string]string{"error": "whole config"})
			return
		}
		parent, _ := walk(s.config, parts[:len(parts)-1])
		if m, ok := parent.(map[string]any); ok {
			delete(m, parts[len(parts)-1])
		}
		if m, ok := body.(map[string]any); ok {
			merge(s.config, m)
		}
	}
	s.save()
	w.Header().Set("ETag", s.etag())
	reply(w, 200, map[string]any{"status": "ok"})
}
