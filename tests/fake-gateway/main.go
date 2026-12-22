// fake ay-gateway for the installer tests: reads port and the first client key
// from the config and answers /v1/models. Mode is set at link time.
package main

import (
	"bufio"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"regexp"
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
	fmt.Printf("fake ay-gateway %s mode %s\n", Version, Mode)
	if Mode == "fail" {
		fmt.Fprintln(os.Stderr, "fake gateway: refusing to start")
		os.Exit(1)
	}
	if Mode == "rewrite" {
		rewrite(config)
	}
	port, key, err := readConfig(config)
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
		if auth != key && r.Header.Get("x-api-key") != key {
			http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"object":"list","data":[{"id":"fake-model","owned_by":"fake-%s"}]}`, Version)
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
