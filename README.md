# ay-shipyard

Installer for AyStack on macOS. One `install.sh` puts [ay-gateway](https://github.com/tanguc/ay-gateway) and the rest of the stack in your home directory, without sudo, keeps a record of every file it writes, and can take all of it out again.

It only holds a manifest (`manifest.txt`) that pins versions and checksums. Each component keeps its own repository.

macOS only, Apple Silicon and Intel. The script runs with the `/bin/bash` 3.2 that ships with macOS and needs nothing else from a fresh Mac for a release install.

## Quick start

The repository isn't published yet. From a checkout:

```sh
./install.sh --help
./install.sh --dry-run --components gateway        # show what would happen
./install.sh --components gateway                  # ay-gateway from its GitHub release
./install.sh --src-dir ~/src                       # default set: gateway, bulkhead and ay
```

Once it is published, the same works piped from curl:

```sh
curl -fsSL <raw URL of install.sh> | bash -s -- --components gateway
```

Use `bash`, not `sh`: macOS's `sh` is bash in POSIX mode and works too, but a system where `sh` is another shell doesn't. The whole script is one brace group that bash reads to the end before running anything, so a download cut short is a syntax error and changes nothing.

At the end of a fresh gateway install it prints the generated client key once, with the two variables Claude Code needs:

```sh
export ANTHROPIC_BASE_URL=http://127.0.0.1:8317
export ANTHROPIC_AUTH_TOKEN=<the key>
```

Then sign in to a provider with `~/.local/bin/ay-gateway -config ~/.config/ay-gateway/config.yaml -claude-login`.

## What it installs

| Component | Name in `--components` | Source | Files |
| --- | --- | --- | --- |
| ay-gateway | `gateway` | GitHub release (`--source release`) or a checkout | `~/.local/bin/ay-gateway`, `~/.config/ay-gateway/config.yaml`, LaunchAgent `com.tanguc.ay-gateway` |
| ay-bulkhead | `bulkhead` | checkout (no release assets yet) | `~/.local/share/ay-gateway/plugins/darwin/<arch>/account-scope.dylib` |
| ay-logbook | `logbook` | checkout | `archive.dylib` next to the other plugins, `~/.local/bin/archive-{write,send,usage}`, `~/.config/llm-archive/archive.yaml`, LaunchAgents `com.tanguc.ay-logbook-writer` and `com.tanguc.ay-logbook-sender` |
| ay CLI | `ay` | checkout | `~/.local/bin/ay`, `~/.config/ay/config.yaml` |
| AyBar | `aybar` | checkout, needs Xcode and Tuist | `/Applications/AyBar.app`, or `~/Applications/AyBar.app` when `/Applications` isn't writable |

Only ay-gateway publishes release assets today, so the other components are built from local checkouts. With `--src-dir` (or `--source build`) the default set is `gateway,bulkhead,ay`. Without it the default is `gateway` alone, so a plain `curl | bash` works. Asking for bulkhead, logbook, ay or aybar without `--src-dir` stops before changing anything and says which checkout is missing. AyBar is skipped with a message when Tuist or Xcode is missing.

Other paths:

| What | Where |
| --- | --- |
| gateway credentials (auth dir) | `~/.ay-gateway`, mode 0700 |
| service logs | `~/Library/Logs/ay-gateway/`, `~/Library/Logs/ay-logbook/` |
| logbook data | `~/.local/share/llm-archive/` (queue, spill, usage), mode 0700 |
| installer state | `~/.local/share/ay-shipyard/` (`manifest.tsv`, `state`, `backups/`) |
| installer log | `~/Library/Logs/ay-shipyard/install.log` |

`manifest.tsv` has one line per file or directory the installer created or took over: kind, path, sha256, origin (`created`, `adopted`, `kept`), backup path, component, class and extra flags. Uninstall works from this file alone.

### Plugins

The gateway searches `<plugins.dir>/darwin/<goarch>/` first, then `<plugins.dir>/`, non-recursively. File names are `<id>.dylib` or `<id>-v<version>.dylib`; the highest version wins, the arch directory wins a tie, and after loading the gateway deletes the other files of the same id it didn't pick. So the installer writes plugins into the arch directory, writes an absolute `plugins.dir` (launchd runs jobs from `/`, so a relative path would point at `/plugins`), and refuses to install a plugin when another copy of the same id is already in either directory.

A plugin compiles against the gateway module version pinned in its `go.mod`. The installer reads that pin and refuses the plugin when it differs from the gateway it installs or already installed: the release version, or the nearest tag of the gateway checkout in build mode. A plugin checkout with a `go.work` or a `replace` for ay-gateway is refused too, because its gateway version can't be checked.

ay-bulkhead is installed but left disabled (`plugins.configs.account-scope.enabled: false`): it refuses a configuration without at least one scope besides the default one, and only you know your scopes. Its README explains the configuration. Once you've added a scope, set `enabled: true` and add `require: ["account-scope"]` under `plugins`.

### ay-logbook

The logbook needs a receiver to ship its data. Without `--logbook-receiver user@IP` the binaries and the plugin are installed, the plugin stays disabled and no agent is started. With it, the installer writes `archive.yaml` (0600) with an internal-disk queue and spill under `/System/Volumes/Data<HOME>/.local/share/llm-archive`, reads the volume UUID with `diskutil`, creates the data directories with mode 0700 and loads the writer and sender agents. A HOME on an external volume is refused for this step, since both queues must sit on the internal disk.

### ay CLI

The starter `~/.config/ay/config.yaml` has one gateway (`main`, the installed one) and one profile (`claude`, shell function `cc-claude`). The Claude model IDs come from the manifest. ay reads the client key from the gateway config on every run.

## Commands and flags

```
install.sh [install|uninstall|status|doctor] [options]
```

`install` is the default. `status` lists what is installed. `doctor` runs read-only checks: versions, PATH, LaunchAgents loaded, the gateway answering `/v1/models` with the client key, plugin signatures, quarantine flags, files that changed since install (a changed config is a warning, any other file a failure). Neither command writes anything, not even the log.

| Flag | Effect |
| --- | --- |
| `--components LIST` | comma-separated subset of `gateway,bulkhead,logbook,aybar,ay`; installed in that order whatever the order given |
| `--source release\|build` | `release` (default): ay-gateway from its GitHub release, the rest from checkouts. `build`: everything from checkouts |
| `--src-dir DIR` | parent of the checkouts: `DIR/ay-gateway`, `DIR/ay-bulkhead`, `DIR/ay-logbook`, `DIR/ay`, `DIR/aybar` |
| `--src NAME=PATH` | checkout for one component, repeatable, wins over `--src-dir` |
| `--release-base-url URL` | where release assets live, as `URL/v<version>/<asset>`; `https://` or `file://` |
| `--manifest FILE` | a component manifest instead of the one built into the script |
| `--port N` | gateway port, default 8317, remembered for later runs |
| `--prefix DIR` | binaries in `DIR/bin`, plugins in `DIR/share/ay-gateway/plugins`, default `~/.local`; remembered, and changing it needs an uninstall first |
| `--logbook-receiver H` | `user@IP` of the logbook receiver |
| `--dry-run` | print every action and change nothing: no download, no build, no file, no log, no launchctl call that changes state |
| `--yes` | never prompt; confirms `--purge`; does not edit your shell rc file |
| `--modify-rc` | add the PATH block to your shell rc file without asking |
| `--no-service` | write no LaunchAgents; the gateway is started by you |
| `--adopt` | take over files of an install ay-shipyard didn't make, after backing them up |
| `--force` | replace or remove files ay-shipyard wrote that were changed since |
| `--purge` | uninstall also removes configs, credentials and data |
| `--use-sudo` | allow sudo for a target outside your home that you can't write |
| `--allow-root` | run as root anyway |

Exit codes: 0 done, 1 failed while changing things (the state manifest lists what is there, `uninstall` removes it), 2 usage error, 3 refused before changing anything.

## Side effects

This is the part to read before running it on a machine that already has a gateway.

**sudo.** A per-user install never calls sudo. The installer refuses to run as root (files in your home would end up owned by root) unless `--allow-root`. When a target outside your home isn't writable, like `/Applications` for a standard user or `--prefix /usr/local`, it falls back or stops: AyBar goes to `~/Applications`, a prefix stops with an explanation before anything changes. Only with `--use-sudo` does it run `sudo -v` once and then one `sudo` command per step, printing why. Nothing under HOME is ever done with sudo; a directory in your home you can't write is reported as a permission problem. Files installed with sudo are marked in the state manifest, and uninstall needs `--use-sudo` to remove them.

**Existing installs.** Before changing anything it checks every target. A binary, config, plist or app at one of its paths that isn't in its state manifest stops the install, as does a loaded `com.tanguc.ay-gateway` job, a Homebrew service running a gateway, or anything else listening on the port (`lsof -nP -iTCP:<port> -sTCP:LISTEN`; the message names the process). With `--adopt` it backs the files up under `~/.local/share/ay-shipyard/backups/adopted/`, boots out a foreign job before replacing its plist, and uninstall later puts the originals back and loads the job again if it was loaded. A foreign config is never rewritten, even when adopted: it is kept as is and used, and its client key is not printed. `--adopt` still refuses a LaunchAgent that runs the gateway with a config at another path, and a job loaded from a plist somewhere else, because taking those over would change which config runs.

**Config files.** A config ay-shipyard wrote and you didn't touch is updated in place when a later run has something new for it. A config you edited is kept; the new version goes next to it as `config.yaml.new`, and the run says so. A run with nothing new leaves an edited config alone and writes no `.new` file. The gateway may rewrite its config when it starts (an older gateway fills in a missing `server-id` and drops comments). The installer writes a `server-id` up front, and if the file still changes during the restart it records the gateway's version instead of treating it as your edit. Configs are mode 0600.

**Idempotency.** A second run with nothing new downloads nothing, restarts nothing, rewrites nothing and prints `nothing to do`.

**Upgrades.** A new binary is copied to a temp file in the target directory and renamed over the old one. The previous version is kept in `~/.local/share/ay-shipyard/backups/prev/`. The gateway is restarted (`launchctl kickstart -k`) and must answer `GET /v1/models` with the client key within 20 seconds. If it doesn't, every file the run replaced or added is restored, the state file goes back to what it was, the gateway is restarted again and the run exits 1.

**Downloads.** The archive's SHA-256 must match both the release's `checksums.txt` and the pin in the manifest; on a mismatch nothing is installed. Everything is downloaded, verified, unpacked and built in a temp directory before the first file in your home changes. Archives with absolute or `..` paths are refused. Only `https://` and `file://` URLs are followed. The quarantine flag is removed from what gets installed. Binaries and dylibs built locally are ad-hoc signed (`codesign -s - --force`). The installer checks the CPU (arm64 or x86_64, and installs the arm64 build when the shell runs under Rosetta) and the minimum macOS version per component.

**PATH.** When `~/.local/bin` isn't on PATH, the installer offers to add this block to `~/.zshrc` (zsh, the default) or `~/.bash_profile` (bash):

```sh
# >>> ay-shipyard >>>
export PATH="$HOME/.local/bin:$PATH"
# <<< ay-shipyard <<<
```

It asks on a terminal, adds it with `--modify-rc`, and with `--yes` alone only prints the line. It is added once, and uninstall removes exactly those lines, restoring the file byte for byte (including a missing final newline, and deleting the file if the installer created it). An rc file that is a symlink, for example one managed by a dotfiles tool, is never written through.

**LaunchAgents.** The installer writes the plist with absolute paths (launchd doesn't expand `~`), boots out a loaded job with the same label, then runs `launchctl bootstrap gui/<uid>` and `kickstart`, and waits for the health check. Uninstall boots the jobs out before it removes their binaries. When HOME or the install paths sit on an external volume it warns that launchd jobs may be denied access at login.

**Secrets.** The client key is generated with `openssl rand -hex 24`, written only into the 0600 gateway config, printed once at the end and never logged. Health checks pass it to curl on stdin, not on the command line.

**Failures.** Every step is logged to `~/Library/Logs/ay-shipyard/install.log`. A failure prints the step it stopped in. Each file is recorded in the state manifest right after it lands, so `uninstall` cleans up after a run that stopped halfway.

**Builds.** Build mode runs `go build` (and Tuist and `xcodebuild` for AyBar) in your checkouts with your Go settings, so Go uses its usual build cache and module cache and keeps its local telemetry counters under `~/Library/Application Support/go`. The outputs go to a temp directory, never into the checkout, except for AyBar: Tuist generates its Xcode project inside the AyBar checkout. Go is not allowed to download a newer toolchain on its own: when the installed Go is older than a `go.mod` asks for, the installer stops and says so.

**The gateway's own files.** At runtime ay-gateway creates `~/.ay-gateway/kv.db`, shadow copies of loaded plugins in `<plugins.dir>/.shadow/`, `$TMPDIR/ay-pluginhost/`, and, when the control panel is on, `~/.config/ay-gateway/static/management.html`. The installer turns the control panel off. The gateway contacts upstream services at startup (model catalogs, client version checks); that is the gateway's behavior, not the installer's. ay-shipyard itself sends nothing anywhere except the release downloads.

## Uninstall

```sh
./install.sh uninstall            # keep configs, credentials and data
./install.sh uninstall --purge    # remove those too (asks, or --yes)
```

Uninstall stops the agents, removes every file in the state manifest (newest first), restores backups of files it had taken over, removes the PATH block and the directories it created once they are empty, then deletes its own state and log.

- A file changed since install is kept and reported, and the state manifest stays so a later `uninstall --force` can finish.
- Configs and the auth dir are kept unless `--purge`. A kept gateway config still starts with the `# written by ay-shipyard` header, so a later install reuses it, with the same client key.
- `--purge` deletes only what ay-shipyard created: an auth dir that existed before, or a config that was yours before `--adopt`, is left in place and reported.
- Service logs the agents wrote are removed; other files in the log directories are kept unless `--purge`.
- `$TMPDIR/ay-pluginhost` is left alone, even with `--purge`: every gateway of the same user shares it.

## Tests

```sh
bun test                                   # stubbed suite, about 3 minutes
AY_SHIPYARD_E2E=1 bun test tests/e2e.test.ts
AY_SHIPYARD_DENYLIST=~/.config/ay-shipyard/denylist bun test tests/lint.test.ts   # extra private patterns, one per line
```

The suite is TypeScript under `bun test`. Every test runs `install.sh` with `/bin/bash` (3.2) as a subprocess, with `HOME` set to a fresh directory under `/tmp` and a PATH that starts with `tests/stubs/`. The stubs replace `launchctl`, `sudo`, `lsof`, `codesign`, `pgrep`, `go`, `tuist`, `xcodebuild`, `xcode-select`, `diskutil`, and on demand `id`, `uname`, `sw_vers`, `sysctl` and `df`; `curl` and `xattr` pass through to the real tools and log their calls. Every stub logs its arguments, and tests assert on that log: sudo never called, bootstrap after the plist exists, bootout before a plist is replaced. The `launchctl` stub keeps loaded jobs in the test's own directory and starts their programs, so a fake gateway (`tests/fake-gateway`, a small Go server built once into `tests/.cache`) really answers `/v1/models`. Release fixtures are real tarballs with a `checksums.txt`, served over `file://`. Many tests compare a snapshot of the whole temp HOME before and after.

Nothing in the suite touches the real HOME, real launchd, real sudo, `/Applications` (`AY_SHIPYARD_APPLICATIONS_DIR` points at a temp directory) or the ports 8317, 8319 and 8320.

The end-to-end test is opt-in. It builds the real ay-gateway, ay-bulkhead and ay from checkouts next to this repository (or `AY_SHIPYARD_SRC_DIR`) with Go offline from the module cache, installs them into a temp HOME with `--no-service`, starts the gateway itself under `sandbox-exec` with outbound traffic limited to localhost, checks `/v1/models`, runs the real `ay list` on the starter config, stops the gateway, and checks that `uninstall --purge` leaves the temp HOME exactly as it was.

Lint:

```sh
bash -n install.sh && shellcheck -s bash install.sh
```

The lint tests also check that the manifest embedded in `install.sh` matches `manifest.txt`, so edit both together.

Environment variables used by the tests, also usable by hand:

| Variable | Default | Use |
| --- | --- | --- |
| `AY_SHIPYARD_APPLICATIONS_DIR` | `/Applications` | where AyBar goes when writable |
| `AY_SHIPYARD_LABEL_PREFIX` | `com.tanguc.` | LaunchAgent label prefix of a fresh install (an install keeps the labels it was made with), for a throwaway label in a real launchd check |
| `AY_SHIPYARD_HEALTH_TIMEOUT` | `20` | seconds to wait for `/v1/models` |
