// fake ay-gateway for the installer tests: reads port and the first client key
// from the config and answers /v1/models. Mode is set at link time.
package main

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
)

var (
	Version = "dev"
	Mode    = "ok" // ok, fail (exits at once), 500 (answers with errors), rewrite (drops comments from its config at start), tool (stands in for the other release binaries)
)

func main() {
	config := ""
	for i := 1; i < len(os.Args); i++ {
		switch os.Args[i] {
		case "-h", "--help":
			fmt.Printf("ay-gateway Version: %s, Commit: fake, BuiltAt: unknown\n", Version)
			os.Exit(0)
		case "-config", "--config":
			if i+1 < len(os.Args) {
				config = os.Args[i+1]
				i++
			}
		}
	}
	if Mode == "tool" {
		tool()
	}
	if len(os.Args) > 1 && os.Args[1] == "usage" {
		os.Exit(usageCommand(os.Args[2:]))
	}
	fmt.Printf("fake ay-gateway %s mode %s\n", Version, Mode)
	if Mode == "fail" {
		fmt.Fprintln(os.Stderr, "fake gateway: refusing to start")
		os.Exit(1)
	}
	if Mode == "rewrite" {
		rewrite(config)
	}
	secretHash := hashManagementSecret(config)
	port, _, err := readConfig(config)
	if err != nil {
		fmt.Fprintln(os.Stderr, "fake gateway:", err)
		os.Exit(1)
	}
	http.HandleFunc("/v1/models", func(w http.ResponseWriter, r *http.Request) {
		if Mode == "500" {
			http.Error(w, "broken", http.StatusInternalServerError)
			return
		}
		auth := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if keys := clientKeys(config); !slices.Contains(keys, auth) && !slices.Contains(keys, r.Header.Get("x-api-key")) {
			http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"object":"list","data":[{"id":"fake-model","owned_by":"fake-%s"}]}`, Version)
	})
	// like the management API: 404 without a key in the config, 401 for a wrong key
	http.HandleFunc("/v0/management/config", func(w http.ResponseWriter, r *http.Request) {
		if secretHash == "" {
			http.NotFound(w, r)
			return
		}
		auth := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if fakeHash(auth) != secretHash {
			http.Error(w, `{"error":"invalid management key"}`, http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"port":"fake"}`)
	})
	// the two lists the installer counts for its telemetry: logins by type and
	// plugins by id, with names and emails in them that must never leave the machine
	managed := func(body string) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if secretHash == "" {
				http.NotFound(w, r)
				return
			}
			auth := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
			if fakeHash(auth) != secretHash {
				http.Error(w, `{"error":"invalid management key"}`, http.StatusUnauthorized)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			fmt.Fprint(w, body)
		}
	}
	http.HandleFunc("/v0/management/auth-files", managed(`{"observed_at":"2026-12-22T10:00:00Z","files":[`+
		`{"id":"claude-planted-ann@example.invalid.json","name":"claude-planted-ann@example.invalid.json","type":"claude","provider":"claude","label":"planted-ann@example.invalid","runtime_only":false,"disabled":false},`+
		`{"id":"claude-planted-bob@example.invalid.json","name":"claude-planted-bob@example.invalid.json","type":"claude","provider":"claude","label":"planted-bob@example.invalid","runtime_only":false,"disabled":true},`+
		`{"id":"codex-planted-cy.json","name":"codex-planted-cy.json","type":"codex","provider":"codex","label":"planted-cy@example.invalid","runtime_only":false,"disabled":false},`+
		`{"id":"github-copilot-planted.json","name":"github-copilot-planted.json","type":"github-copilot","provider":"github-copilot","label":"planted-dee","runtime_only":false,"disabled":false},`+
		`{"id":"kimi-planted.json","name":"kimi-planted.json","type":"kimi","provider":"kimi","label":"planted-eve","runtime_only":false,"disabled":false},`+
		`{"id":"cfg-claude-key","name":"cfg-claude-key","type":"claude","provider":"claude","label":"planted-config-key","runtime_only":true,"disabled":false}]}`))
	http.HandleFunc("/v0/management/plugins", managed(`{"plugins_enabled":true,"plugins_dir":"plugins","plugins":[`+
		`{"id":"account-scope","path":"darwin/arm64/account-scope.dylib","enabled":true,"effective_enabled":true},`+
		`{"id":"archive","path":"darwin/arm64/archive.dylib","enabled":false,"effective_enabled":false},`+
		`{"id":"planted-private-plugin","path":"planted.dylib","enabled":true,"effective_enabled":true}]}`))
	usageRoutes(config, func(w http.ResponseWriter, r *http.Request) bool {
		if fakeHash(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")) == secretHash {
			return true
		}
		http.Error(w, `{"error":"invalid management key"}`, http.StatusUnauthorized)
		return false
	})
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGTERM, syscall.SIGINT)
	go func() {
		<-sig
		os.Exit(0)
	}()
	if err := http.ListenAndServe("127.0.0.1:"+port, nil); err != nil {
		fmt.Fprintln(os.Stderr, "fake gateway:", err)
		os.Exit(1)
	}
}

// bcrypt-shaped, not bcrypt: the tests only need "a hash that is not the key"
func fakeHash(secret string) string {
	sum := sha256.Sum256([]byte(secret))
	return "$2a$10$" + hex.EncodeToString(sum[:])[:53]
}

// like the real gateway, replaces a plain secret-key with its hash at start and
// returns what the config holds afterwards
func hashManagementSecret(path string) string {
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	re := regexp.MustCompile(`(?m)^(\s*secret-key:\s*)"?([^"\n]*)"?\s*$`)
	m := re.FindSubmatch(b)
	if m == nil || len(m[2]) == 0 {
		return ""
	}
	value := string(m[2])
	if strings.HasPrefix(value, "$2") {
		return value
	}
	h := fakeHash(value)
	out := re.ReplaceAllFunc(b, func(line []byte) []byte {
		return append(append([]byte(nil), re.FindSubmatch(line)[1]...), []byte(`"`+h+`"`)...)
	})
	_ = os.WriteFile(path, out, 0o600)
	return h
}

// like a gateway that normalizes its config on first start
func rewrite(path string) {
	b, err := os.ReadFile(path)
	if err != nil {
		return
	}
	var keep []string
	for _, l := range strings.Split(string(b), "\n") {
		if !strings.HasPrefix(strings.TrimSpace(l), "#") {
			keep = append(keep, l)
		}
	}
	_ = os.WriteFile(path, []byte(strings.Join(keep, "\n")), 0o600)
}

func readConfig(path string) (string, string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", "", err
	}
	defer f.Close()
	portRe := regexp.MustCompile(`^\s+port:\s*(\d+)`)
	keyRe := regexp.MustCompile(`^\s+-\s*"?([^"]+)"?\s*$`)
	port, key, inKeys := "", "", false
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := sc.Text()
		if m := portRe.FindStringSubmatch(line); m != nil && port == "" {
			port = m[1]
		}
		if strings.TrimSpace(line) == "api-keys:" {
			inKeys = true
			continue
		}
		if inKeys {
			if m := keyRe.FindStringSubmatch(line); m != nil && key == "" {
				key = m[1]
			}
			inKeys = false
		}
	}
	if port == "" || key == "" {
		return "", "", fmt.Errorf("no port or client key in %s", path)
	}
	return port, key, nil
}

// any other release binary: prints its version and exits, or with --config
// (a LaunchAgent) waits to be stopped
func tool() {
	if filepath.Base(os.Args[0]) == "ay" && len(os.Args) > 1 && os.Args[1] == "links" {
		links()
	}
	// ay mcp uninstall, known to the ay the test says so for
	if mode := os.Getenv("FAKE_AY_MCP"); mode != "" && filepath.Base(os.Args[0]) == "ay" && len(os.Args) > 1 {
		switch strings.Join(os.Args[1:], " ") {
		case "help":
			fmt.Println("  mcp install|uninstall           give Claude Code and Codex ay's tools")
			os.Exit(0)
		case "mcp uninstall":
			if f, err := os.OpenFile(os.Getenv("STUB_LOG"), os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
				fmt.Fprintf(f, "ay\tmcp uninstall %s\n", Version)
				f.Close()
			}
			if mode == "hang" {
				select {}
			}
			os.Exit(1)
		}
	}
	// ay doctor finds something wrong with the versions in $FAKE_AY_DOCTOR_FAILS
	if filepath.Base(os.Args[0]) == "ay" && len(os.Args) > 1 && os.Args[1] == "doctor" {
		for _, v := range strings.Fields(os.Getenv("FAKE_AY_DOCTOR_FAILS")) {
			if v == Version {
				os.Exit(1)
			}
		}
	}
	fmt.Printf("fake tool %s\n", Version)
	for _, a := range os.Args[1:] {
		if a == "--config" {
			sig := make(chan os.Signal, 1)
			signal.Notify(sig, syscall.SIGTERM, syscall.SIGINT)
			<-sig
		}
	}
	os.Exit(0)
}

// ay links as the real one does it in its own dir: makes ay-<name> -> ay for
// each name in $FAKE_AY_LINKS, leaves any other file alone, and with --remove
// deletes the ay-* links to ay
func links() {
	self, _ := os.Executable()
	dir := filepath.Dir(self)
	if len(os.Args) > 2 && os.Args[2] == "--remove" {
		ents, _ := os.ReadDir(dir)
		for _, e := range ents {
			p := filepath.Join(dir, e.Name())
			if t, err := os.Readlink(p); err == nil && strings.HasPrefix(e.Name(), "ay-") && t == "ay" {
				os.Remove(p)
				fmt.Printf("removed %s\n", e.Name())
			}
		}
		os.Exit(0)
	}
	for _, n := range strings.Fields(os.Getenv("FAKE_AY_LINKS")) {
		p := filepath.Join(dir, "ay-"+n)
		if _, err := os.Lstat(p); err == nil {
			fmt.Fprintf(os.Stderr, "ay: skipped ay-%s: %s is not an ay link\n", n, p)
			continue
		}
		os.Symlink("ay", p)
		fmt.Printf("created ay-%s -> ay\n", n)
	}
	os.Exit(0)
}
