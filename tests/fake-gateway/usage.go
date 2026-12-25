// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

// the client keys and what they see of the usage, as the real gateway has it: the
// keys can be changed while it runs, and from 0.9 on a key sees its own usage until
// it gets access to all of it
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

func countsUsage() bool {
	p := strings.Split(Version, ".")
	minor, _ := strconv.Atoi(p[1])
	return p[0] != "0" || minor >= 9
}

var (
	keyBlock = regexp.MustCompile(`(?m)^  api-keys:\n((?:[ \t]+- .*\n?)*)`)
	authDir  = regexp.MustCompile(`(?m)^  auth-dir: "([^"]+)"`)
)

func clientKeys(config string) []string {
	b, _ := os.ReadFile(config)
	var keys []string
	if m := keyBlock.FindSubmatch(b); m != nil {
		for _, l := range strings.Split(strings.TrimSpace(string(m[1])), "\n") {
			keys = append(keys, strings.Trim(strings.TrimPrefix(strings.TrimSpace(l), "- "), `"`))
		}
	}
	return keys
}

func sum(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:])
}

func usageRoutes(config string, managed func(http.ResponseWriter, *http.Request) bool) {
	store := func() string {
		b, _ := os.ReadFile(config)
		if m := authDir.FindSubmatch(b); m != nil {
			return filepath.Join(string(m[1]), "kv.db")
		}
		return ""
	}
	seesAll := func(key string) bool {
		b, _ := os.ReadFile(store())
		return strings.Contains(string(b), sum(key))
	}
	etag := func() string {
		b, _ := os.ReadFile(config)
		return `"` + sum(string(b)) + `"`
	}
	http.HandleFunc("GET /v8/management/config/access/api-keys", func(w http.ResponseWriter, r *http.Request) {
		if managed(w, r) {
			w.Header().Set("ETag", etag())
			body, _ := json.Marshal(clientKeys(config))
			w.Write(body)
		}
	})
	http.HandleFunc("PUT /v8/management/config/access/api-keys", func(w http.ResponseWriter, r *http.Request) {
		if !managed(w, r) {
			return
		}
		var keys []string
		if body, _ := io.ReadAll(r.Body); json.Unmarshal(body, &keys) != nil || os.Getenv("FAKE_KEYS_REFUSED") != "" {
			http.Error(w, "{}", http.StatusBadRequest)
			return
		}
		if r.Header.Get("If-Match") != etag() {
			http.Error(w, "{}", http.StatusPreconditionFailed)
			return
		}
		block := "  api-keys:\n"
		for _, k := range keys {
			block += fmt.Sprintf("    - %q\n", k)
		}
		b, _ := os.ReadFile(config)
		os.WriteFile(config, keyBlock.ReplaceAllLiteral(b, []byte(block)), 0o600)
		fmt.Fprint(w, `{"status":"ok"}`)
	})
	if !countsUsage() {
		return
	}
	http.HandleFunc("GET /v1/usage/prices", func(w http.ResponseWriter, r *http.Request) {
		key := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !slices.Contains(clientKeys(config), key) {
			http.Error(w, "{}", http.StatusUnauthorized)
			return
		}
		fmt.Fprintf(w, `{"access":%q,"prices":[]}`, map[bool]string{true: "all", false: "own"}[seesAll(key)])
	})
	http.HandleFunc("GET /v8/management/consumers", func(w http.ResponseWriter, r *http.Request) {
		if !managed(w, r) {
			return
		}
		for i, k := range clientKeys(config) {
			fmt.Fprintf(w, "%-4s --fingerprint %s --index %d\n", map[bool]string{true: "all", false: "own"}[seesAll(k)], sum(k)[:8], i)
		}
	})
	http.HandleFunc("PUT /v8/management/unnamed-keys/{fp}/usage-access", func(w http.ResponseWriter, r *http.Request) {
		if !managed(w, r) {
			return
		}
		var body struct {
			Access string
			Index  int
		}
		json.NewDecoder(r.Body).Decode(&body)
		keys := clientKeys(config)
		if body.Index < 0 || body.Index >= len(keys) || sum(keys[body.Index])[:8] != r.PathValue("fp") {
			http.Error(w, "{}", http.StatusConflict)
			return
		}
		b, _ := os.ReadFile(store())
		left := strings.ReplaceAll(string(b), sum(keys[body.Index])+"\n", "")
		if body.Access == "all" {
			left += sum(keys[body.Index]) + "\n"
		}
		os.WriteFile(store(), []byte(left), 0o600)
	})
}

// ay-gateway usage import|access. A gateway without it starts when it is called that way
func usageCommand(args []string) int {
	if f, err := os.OpenFile(os.Getenv("STUB_LOG"), os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
		fmt.Fprintf(f, "gateway-usage\t%s\t%s\n", Version, strings.Join(args, " "))
		f.Close()
	}
	if !countsUsage() {
		return 9
	}
	if strings.Contains(os.Getenv("FAKE_USAGE_FAILS"), args[0]) {
		fmt.Fprintln(os.Stderr, "error: the gateway does not answer")
		return 1
	}
	url, rest, flags := "", []string{}, map[string]string{}
	for i := 1; i < len(args); i++ {
		switch args[i] {
		case "--url":
			url = args[i+1]
			i++
		case "--fingerprint", "--index":
			flags[args[i]] = args[i+1]
			i++
		case "--fill-cost", "--replace":
		default:
			rest = append(rest, args[i])
		}
	}
	call := func(method, path string, body []byte) (int, []byte) {
		req, _ := http.NewRequest(method, url+"/v8/management"+path, bytes.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+os.Getenv("AY_GATEWAY_MANAGEMENT_KEY"))
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			return 0, nil
		}
		defer res.Body.Close()
		out, _ := io.ReadAll(res.Body)
		return res.StatusCode, out
	}
	if args[0] == "access" && len(rest) == 1 {
		body := fmt.Sprintf(`{"access":%q,"index":%s}`, rest[0], flags["--index"])
		if code, _ := call("PUT", "/unnamed-keys/"+flags["--fingerprint"]+"/usage-access", []byte(body)); code != 200 {
			return 1
		}
		return 0
	}
	code, out := call("GET", "/consumers", nil)
	if code != 200 {
		return 1
	}
	if args[0] == "access" {
		os.Stdout.Write(out)
		return 0
	}
	lines := 0
	for _, f := range rest {
		b, err := os.ReadFile(f)
		if err != nil {
			fmt.Fprintln(os.Stderr, "error:", err)
			return 1
		}
		lines += bytes.Count(b, []byte("\n"))
	}
	fmt.Printf("%d lines read\n%d imported, 0 of them into hours only\n0 gave their cost and working time to requests an older gateway counted\n0 are of 0 accounts this gateway does not know, left out\n", lines, lines)
	return 0
}
