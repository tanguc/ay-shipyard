# ay-shipyard

Installer for AyStack on macOS. One `install.sh` downloads the whole stack from the GitHub releases of each component ([ay-gateway](https://github.com/tanguc/ay-gateway), ay-bulkhead, ay-logbook, the ay CLI and [AyBar](https://github.com/tanguc/ay-bar)), puts it in your home directory, keeps a record of every file it writes, and can take all of it out again.

It only holds a manifest (`manifest.txt`) that pins each component's version and SHA-256 checksums. Each component keeps its own repository and releases; a daily job here moves the manifest to their latest releases.

macOS only, Apple Silicon and Intel. The script runs with the `/bin/bash` 3.2 that ships with macOS and needs nothing else from a fresh Mac for a release install.

## Requirements

- macOS on Apple Silicon or Intel. The gateway, the plugins and `ay` need macOS 12, Claude Code needs macOS 13, AyBar needs macOS 15 (on an older Mac a default install skips AyBar with a note).
- Claude Code 2.1.354 or later, the first version with Opus 5.6 and Sonnet 5.6. `ay` refuses to start an older one. The installer offers to install or update it (see [Claude Code](#claude-code)).
- No password manager and no secret store. The client key and the management key are generated on your Mac with `openssl` and kept in files only you can read (mode 0600).

## Quick start

```sh
curl -fsSL https://ay.sergentanguc.com/download | bash
```

That link redirects to the latest release on GitHub, and it records the IP address of each download and the location derived from it (country, region, city, network), kept indefinitely. It does this before the installer runs, so `--no-telemetry` does not cover it. The GitHub URL does not go through it:

```sh
curl -fsSL https://github.com/tanguc/ay-shipyard/releases/latest/download/install.sh | bash
```

`checksums.txt` is at https://ay.sergentanguc.com/checksums.txt and next to `install.sh` in the GitHub release. To read and check the script before running it:

```sh
curl -fsSL -o install.sh https://ay.sergentanguc.com/download
curl -fsSLO https://ay.sergentanguc.com/checksums.txt
shasum -a 256 -c --ignore-missing checksums.txt
bash install.sh --dry-run      # show what would happen
bash install.sh                # the whole stack
```

Use `bash`, not `sh`: macOS's `sh` is bash in POSIX mode and works too, but a system where `sh` is another shell doesn't. The whole script is one brace group that bash reads to the end before running anything, so a download cut short is a syntax error and changes nothing.

Then:

1. Run the installer. If Claude Code is missing or too old it asks `Install Claude Code now? [Y/n]` (or `Update`). It asks once whether Claude Code may skip permission prompts (see [Permissions](#permissions)), and whether to add `~/.local/bin` to your `PATH`, which `ay` needs to work by name. At the end it asks `Sign in to an account now? [Y/n]`. Answer yes and `ay login` opens the browser, names the account from its email and writes it into the ay config. If you skip it, or there's no terminal, run `ay login` yourself later.
2. Run `ay`. The first Claude account you sign in is the default, so plain `ay` starts Claude Code on it, and `ay <name>` starts another account. If the installer added `~/.local/bin` to your `PATH`, open a new terminal first.

No shell functions are needed: every profile also gets an `ay-<name>` command in `~/.local/bin` (`ay-gmail` runs `ay gmail`), made by `ay links` during the install and by `ay login` for each new account. If you want shell functions on top, run the installer with `--shell-functions`.

To use the gateway from another client, or from Claude Code without `ay`, point it at the gateway with the client key, which is under `access.api-keys` in `~/.config/ay-gateway/config.yaml`. The installer never prints it:

```sh
export ANTHROPIC_BASE_URL=http://127.0.0.1:8317
export ANTHROPIC_AUTH_TOKEN=<the key>
```

`--no-login` skips the question. `--login claude` (or `codex`, `copilot`, `antigravity`) runs `ay login --provider <it> --yes` at the end without asking; it still opens the browser on this Mac. A failed `ay login` never fails the install: it says how to run it again.

### Claude Code

When `ay` is installed, the installer looks for `claude` on your `PATH` and in `~/.local/bin`, after its own files are in place and before the sign-in question. If it's there in version 2.1.354 or later, nothing happens. Otherwise, on a terminal, it asks:

| Found | On Enter or `y` it runs |
| --- | --- |
| no `claude` | Anthropic's installer, `curl -fsSL https://claude.ai/install.sh \| bash` ([docs](https://code.claude.com/docs/en/setup)) |
| an older version | `claude update` |

`--yes` does it without asking. Without a terminal and without `--yes` it only prints the command, and `--no-claude-code` skips the whole step. It never uses npm or sudo. If the command fails, or the version is still too old afterwards, the install still succeeds and says what to run by hand; a Homebrew install of Claude Code updates with `brew upgrade claude-code`.

`uninstall` never removes Claude Code, even when this step installed it. Anthropic's [setup page](https://code.claude.com/docs/en/setup#uninstall-claude-code) says how to.

## What it installs

| Component | Name in `--components` | Files |
| --- | --- | --- |
| ay-gateway | `gateway` | `~/.local/bin/ay-gateway`, `~/.config/ay-gateway/config.yaml`, LaunchAgent `com.tanguc.ay-gateway` |
| ay-bulkhead | `bulkhead` | `~/.local/share/ay-gateway/plugins/darwin/<arch>/account-scope.dylib` |
| ay-logbook | `logbook` | `archive.dylib` next to the other plugins, `~/.local/bin/archive-{write,send,usage}`, `~/.config/llm-archive/archive.yaml`, LaunchAgents `com.tanguc.ay-logbook-writer` and `com.tanguc.ay-logbook-sender` |
| ay CLI | `ay` | `~/.local/bin/ay`, `~/.config/ay/config.yaml`, and the `~/.local/bin/ay-<name>` symlinks `ay links` makes, one per profile |
| management key | with `gateway` | `~/.config/ay/main.management-key`, and an entry in `~/.aybar/credentials.json` when AyBar is installed (see Management key) |
| install ID | with telemetry on | `~/.config/ay/install-id` (mode 0600), a random UUID sent with the install statistics (see Telemetry); removed by `uninstall` |
| AyBar | `aybar` (or `ay-bar`, its repository name) | `/Applications/AyBar.app`, or `~/Applications/AyBar.app` (see sudo below) |

### Release mode and build mode

**Release mode** (`--source release`, the default) downloads every component that has a release in the manifest. Without `--components` that is gateway, bulkhead, ay and AyBar. The logbook is opt-in: it joins with `--logbook-receiver` or when `--components` names it, and an install that already has it keeps it and keeps upgrading it. A component whose manifest entry says `release=none` is left out of the default set, and naming it in `--components` stops the run unless a checkout is given for it.

**Build mode** (`--source build --src-dir DIR`) builds everything from local checkouts (`DIR/ay-gateway`, `DIR/ay-bulkhead`, `DIR/ay-logbook`, `DIR/ay`, `DIR/ay-bar`, or `DIR/aybar` for a checkout made before the rename), with `gateway,bulkhead,ay` as the default set (`--logbook-receiver` adds the logbook). AyBar needs Xcode and Tuist and is skipped with a message when they're missing.

The two mix: in release mode, `--src NAME=PATH` builds that one component from a checkout even though it has a release, and `--src-dir` fills in components without a release (and adds `gateway,bulkhead,ay` to the default set).

Other paths:

| What | Where |
| --- | --- |
| gateway credentials (auth dir) | `~/.ay-gateway`, mode 0700 |
| service logs | `~/Library/Logs/ay-gateway/` (mode 0700), `~/Library/Logs/ay-logbook/` |
| logbook data | `~/.local/share/llm-archive/` (queue, spill, usage), mode 0700 |
| installer state | `~/.local/share/ay-shipyard/` (`manifest.tsv`, `state`, `backups/`) |
| installer log | `~/Library/Logs/ay-shipyard/install.log` |

`manifest.tsv` has one line per file or directory the installer created or took over: kind, path, sha256, origin (`created`, `adopted`, `kept`), backup path, component, class and extra flags (for a LaunchAgent, its label). Uninstall works from this file alone.

### Plugins

The gateway searches `<plugins.dir>/darwin/<goarch>/` first, then `<plugins.dir>/`, non-recursively. File names are `<id>.dylib` or `<id>-v<version>.dylib`; the highest version wins, the arch directory wins a tie, and after loading the gateway deletes the other files of the same id it didn't pick. So the installer writes plugins into the arch directory, writes an absolute `plugins.dir` (launchd runs jobs from `/`, so a relative path would point at `/plugins`), and refuses to install a plugin when another copy of the same id is already in either directory.

A plugin only loads in the gateway version it was compiled against. A plugin release says which one in its `compat.txt` (`gateway=<version>`), and the manifest repeats it as `<plugin>.gateway`. The installer refuses a plugin whose version differs from the gateway it installs or already installed: first from the manifest, before any download, then from the release's own `compat.txt`, before any file changes. In build mode it reads the `github.com/tanguc/ay-gateway` pin in the plugin's `go.mod` instead, and refuses a checkout with a `go.work` or a `replace` for ay-gateway, because its gateway version can't be checked. A gateway upgrade alone is refused while an installed plugin is built for the old gateway; add the plugin to `--components` to move both.

ay-bulkhead is installed but left disabled (`plugins.configs.account-scope.enabled: false`, no `plugins.require`). `ay login` turns it on with the first Claude pin (ay-bulkhead 0.2.0 and later accept a configuration with pins only); to write scopes by hand instead, see its README, then set `enabled: true` and add `require: ["account-scope"]` under `plugins`.

### ay-logbook

The logbook is not installed by default. It needs a receiver to ship its data, so `--logbook-receiver user@IP` adds it. With `--components` naming it and no receiver, the binaries and the plugin are installed, the plugin stays disabled and no agent is started. With it, the installer writes `archive.yaml` (0600) with an internal-disk queue and spill under `/System/Volumes/Data<HOME>/.local/share/llm-archive`, reads the volume UUID with `diskutil`, creates the data directories with mode 0700 and loads the writer and sender agents. A HOME on an external volume is refused for this step, since both queues must sit on the internal disk.

### ay CLI

The starter `~/.config/ay/config.yaml` has one gateway (`main`, the installed one, with `management_key_file: ~/.config/ay/main.management-key`) and one profile (`claude`, run it with `ay claude`). The Claude model IDs come from the manifest. ay reads the client key from the gateway config on every run, and the management key from that file.

After installing ay the installer runs `ay links` as you, which puts one `ay-<name>` symlink to `ay` per profile in `~/.local/bin` (`ay-claude` for the starter profile; `ay login` adds `ay-<account>` later). `ay links` never touches a file that is not a symlink to ay, such as `ay-gateway`, it skips it with a warning. The links it made are recorded in the state manifest. With a `--prefix` whose `bin` you can't write without sudo, no links are made. Plain `ay` and `ay <name>` need ay 0.4.0 or later, the `ay-<name>` commands 0.8.0. `ay login` (version 0.3.0 and later) adds an `accounts:` entry and, for a Claude account, a `claude-<name>` profile to this file, and rewrites it in its own layout (blank lines go, comments stay). ay-shipyard doesn't count that as an edit of yours, see Config files below.

### Permissions

When the installer first writes the ay config it asks `Let Claude Code run commands and edit files without asking you each time? [y/N]` and writes the answer as `skip_permissions: true` or `false`. With `--yes` or without a terminal the answer is no; `--skip-permissions` answers yes. To change it later, edit that line in `~/.config/ay/config.yaml`, or set the key on one profile.

An ay config that exists already is never changed for this. From ay 0.10.0 on, a config without the key means Claude Code asks (it used to skip); the installer says so once, and `skip_permissions: true` brings the old behavior back.

## Management key

Every gateway install gets a management key, generated by the installer: 32 random bytes from `openssl rand -hex 32` (64 hex characters). Without one the gateway's management API stays off, and so does everything built on it:

- the MCP server of the gateway, `http://127.0.0.1:8317/mcp` (your `--port`), with the header `Authorization: Bearer <key>`
- the plugin switches and the Gateway pane in AyBar's settings
- `ay login`, `ay logout` and `ay doctor`, which create and remove per-account pin keys

Where it lives:

| Where | What |
| --- | --- |
| `management.secret-key` in `~/.config/ay-gateway/config.yaml` | the plain key at first, written by the installer. The gateway replaces it with a bcrypt hash when it starts, so the config never keeps a readable copy |
| `~/.config/ay/main.management-key` | the plain key, one line without a newline, mode 0600. `main` is the gateway's name in the ay config, which points at the file with `management_key_file`. `AY_GATEWAY_MANAGEMENT_KEY` in the environment wins over it on ay's side |
| `gateway-management-key` in `~/.aybar/credentials.json` | the same key, only when AyBar is installed. The file is AyBar's own (mode 0600, one flat JSON object); the installer adds its entry and leaves the others alone |

`management.allow-remote` is written as `false`: the API answers this Mac only.

The installer never prints the key, logs it or sends it anywhere; it is only in the places above. It never replaces an existing key file. When the config holds a hashed key and the key file is gone, the plain key can't be read back:

- a reinstall over a config that an uninstall kept makes a new key by itself, in the key file and in the config; everything else in the config stays, account pins included
- an installed gateway keeps its key, because something else may use it. The run says so once, and `install.sh --new-management-key` makes a new one

A config you edited or adopted is never rewritten otherwise, so it gets no key; the run says so and what to set. The AyBar entry is added once (an entry already there, or one you remove later, is left as it is).

`install.sh doctor` checks that the key file exists and is mode 0600, and that `GET /v0/management/config` with it answers 200.

`uninstall` keeps the key file next to the kept gateway config, which only has its hash, and `--purge` removes both. It removes the AyBar entry if the installer added it (the credentials file too, if the installer created it and nothing else is in it). An AyBar entry you changed since is kept.

To rotate by hand, set a new plain `management.secret-key` in the gateway config, restart the gateway (`launchctl kickstart -k gui/$(id -u)/com.tanguc.ay-gateway`; it hashes the value), then write the same value to `~/.config/ay/main.management-key` (mode 0600) and into AyBar under Settings > Gateway.

`ay login` turns the account-scope block on when it creates the first pin. The installer leaves it off: `plugins.configs.account-scope.enabled: false` and no `plugins.require`.

## Approving the apps in Privacy & Security

Nothing in AyStack is notarized; the binaries, dylibs and AyBar are ad-hoc signed. The installer never removes a quarantine flag and never works around Gatekeeper: macOS decides whether to ask, and you approve.

In practice it rarely asks. A file downloaded with `curl` carries no quarantine flag, so Gatekeeper has nothing to check and AyBar, the gateway and the plugins start without a prompt. That's expected, not a bypass. A flag only comes along when an archive holds one itself; the installer then lists the files and leaves the flag in place.

When macOS does ask:

- **AyBar**: open it once (`open /Applications/AyBar.app`). If macOS says it could not verify AyBar, click Done, open System Settings > Privacy & Security, scroll to Security, click "Open Anyway" next to AyBar and confirm with your password or Touch ID. Since macOS 15 this is the only way; Control-click > Open no longer skips the check.
- **A binary or plugin** (ay-gateway, ay, archive-*, a `.dylib`): run it once, or let the gateway try to load it. If it's blocked, the same page shows "Allow Anyway" for it. `install.sh doctor` reports a binary or plugin that still carries an unapproved flag as a failure, and an app as a warning.

Other prompts to expect: **Local Network**, the first time `archive-send` reaches the logbook receiver on your network (allow it, or it can't send; System Settings > Privacy & Security > Local Network changes it later), and **Keychain access** when AyBar reads a stored login (choose Always Allow, or it asks at every start).

## Commands and flags

```
install.sh [install|uninstall|status|doctor] [options]
```

`install` is the default. `status` lists what is installed and the state of each recorded LaunchAgent. `doctor` runs read-only checks: versions, Claude Code (a missing or old one is a warning), PATH, LaunchAgents loaded, the gateway answering `/v1/models` with the client key, the management key file and the management API, plugin signatures, quarantine flags not approved yet, files that changed since install (a changed config is a warning, any other file a failure). Neither command writes anything, not even the log.

| Flag | Effect |
| --- | --- |
| `--components LIST` | comma-separated subset of `gateway,bulkhead,logbook,aybar,ay`; installed in that order whatever the order given |
| `--source release\|build` | `release` (default): components with a release are downloaded, the others built from checkouts. `build`: everything from checkouts |
| `--src-dir DIR` | parent of the checkouts: `DIR/ay-gateway`, `DIR/ay-bulkhead`, `DIR/ay-logbook`, `DIR/ay`, `DIR/ay-bar` (or `DIR/aybar`) |
| `--src NAME=PATH` | build one component from this checkout, even when it has a release; repeatable, wins over `--src-dir` |
| `--release-base-url URL` | a mirror of the releases, laid out as `URL/<repo>/v<version>/<asset>` (for example `URL/ay-gateway/v0.2.1/checksums.txt`); `https://` or `file://`. |
| `--manifest FILE` | a component manifest instead of the one built into the script |
| `--port N` | gateway port, default 8317, remembered for later runs |
| `--prefix DIR` | binaries in `DIR/bin`, plugins in `DIR/share/ay-gateway/plugins`, default `~/.local`; remembered, and changing it needs an uninstall first |
| `--logbook-receiver H` | `user@IP` of the logbook receiver; adds the logbook to the default components |
| `--skip-permissions` | write `skip_permissions: true` into a new ay config, so Claude Code runs commands and edits files without asking (see Permissions) |
| `--new-management-key` | make a new management key when its file is gone (see Management key) |
| `--dry-run` | print every action and change nothing: no download, no build, no file, no log, no launchctl call that changes state |
| `--yes` | never prompt (no sign-in question either); installs or updates Claude Code when needed; confirms `--purge`; does not edit your shell rc file, leaves permission prompts on and never agrees to sudo |
| `--modify-rc` | add the PATH block to your shell rc file without asking |
| `--shell-functions` | also put the `ay shell-init` line, which defines the ay shell functions, in that block; `ay`, `ay <name>` and the `ay-<name>` commands don't need them |
| `--no-claude-code` | don't offer to install or update Claude Code |
| `--no-login` | don't ask to sign in to an account at the end |
| `--login PROVIDER` | at the end run `ay login --provider PROVIDER --yes` without asking; `claude`, `codex`, `copilot` or `antigravity` |
| `--no-service` | write no LaunchAgents; the gateway is started by you |
| `--adopt` | take over files of an install ay-shipyard didn't make, after backing them up |
| `--force` | replace or remove files ay-shipyard wrote that were changed since |
| `--purge` | uninstall also removes configs, credentials and data |
| `--use-sudo` | allow sudo for a target outside your home that you can't write |
| `--allow-root` | run as root anyway |
| `--no-telemetry` | send no install statistics (see Telemetry) |

Exit codes: 0 done, 1 failed while changing things (the state manifest lists what is there, `uninstall` removes it), 2 usage error, 3 refused before changing anything.

## Telemetry

ay-shipyard sends one event at the end of each `install`, `uninstall` and `doctor` run, so we can see which versions get installed, on what kind of Mac, and which steps fail. It says so on its first lines, before it does anything:

```
ay-shipyard sends install statistics: versions, Mac model, CPU, RAM, free disk, locale, time zone, an install ID, your setup choices and, on upgrade and doctor, login and plugin counts.
The receiver stores your IP address and the location derived from it (country, region, city, network) to count usage by country, and keeps it indefinitely.
Turn it off with --no-telemetry or AY_TELEMETRY=0 (DO_NOT_TRACK=1 works too).
```

`status`, `--dry-run`, a usage error (exit 2) and a run you interrupt send nothing.

Turn it off with any of:

- `--no-telemetry`
- `AY_TELEMETRY=0` (also `false`, `no`, `off`)
- `DO_NOT_TRACK=1` (any value but empty, `0` or `false`)

With telemetry off nothing is sent, no install ID is created and the gateway is not asked for its counts. An empty `telemetry.url` in the manifest sends nothing either.

The event goes to the `telemetry.url` in the manifest, `https://ay-telemetry.driftops.cloud/v1/install`. The request is a single `curl` POST over `https://` only, in the background, with a 3 second limit and no retry; it never delays or fails the run, and `~/.curlrc` is not read for it.

The body is this JSON object and nothing else. The fields marked optional are left out when the installer cannot read them:

| Field | Values |
| --- | --- |
| `installer` | the ay-shipyard version, `X.Y.Z`, or `dev` for an unreleased copy |
| `command` | `install`, `upgrade` (an install over an earlier one), `uninstall` or `doctor` |
| `components` | object of component name (`gateway`, `bulkhead`, `logbook`, `ay`, `aybar`) to version: for an install the components it installs, for uninstall and doctor the ones installed before the run. A version is `X.Y.Z`, or `other` for a build ahead of its tag or a version not known yet when the run stopped |
| `macos` | the macOS version from `sw_vers`, such as `15.2`, or `other` |
| `arch` | `aarch64`, `amd64` or `other` |
| `result` | `ok` or `failed` |
| `failed_step` | empty when `ok`; on failure one fixed step name such as `preflight`, `fetch-gateway`, `install-ay`, `health-check` or `remove-file`, never a message or a path. `doctor` failing its checks counts as `failed` at `doctor` |
| `duration` | how long the run took: `0-10s`, `10-30s`, `30-60s`, `1-2m`, `2-5m`, `5-10m` or `10m+` |
| `selected_components` | the components the run was asked to set up (for uninstall and doctor, the ones installed), from the same five names as `components` |
| `aybar` | `true` when AyBar is part of the run (installed, or installed before an uninstall or doctor) |
| `sudo_used` | `true` when a step of this run used `sudo` |
| `source` | `release`, or `checkout` when a component was built from a source checkout |
| `flags` | the names of the options you passed, from a fixed list (`components`, `source`, `src-dir`, `src`, `release-base-url`, `manifest`, `port`, `prefix`, `logbook-receiver`, `yes`, `modify-rc`, `no-service`, `adopt`, `force`, `purge`, `use-sudo`, `allow-root`), never a value |
| `install_id` | optional: a random UUID v4 made at the first install and kept in `~/.config/ay/install-id` (mode 0600), reused by later runs and deleted by `uninstall`. It is not derived from the hardware or from any user data. Left out when no file exists, for example after an install with telemetry off |
| `mac_model` | optional: the model identifier from `sysctl hw.model`, such as `Mac16,1` |
| `cpu` | optional: the CPU name from `sysctl machdep.cpu.brand_string`, such as `Apple M4 Pro`, at most 64 plain characters |
| `ram_gb` | optional: installed memory in whole GiB, such as `24` |
| `disk_free` | optional: free space on the volume holding your home folder, in a bucket: `<20G`, `20-50G`, `50-100G`, `100-250G` or `250G+` |
| `locale` | optional: the system locale, such as `fr_FR` |
| `timezone` | optional: the IANA time zone name from the `/etc/localtime` link, such as `Europe/Paris` |
| `logins` | optional, on `doctor` and `upgrade` only, and only when the gateway you installed answers on this machine and its management key file is there: how many logins the gateway holds per type (`claude`, `codex`, `copilot`, `gemini`, `antigravity`, `other`), for example `{"claude":2,"codex":1}`. Counts only, never an account name, email, file name or key. Logins the gateway holds from its config file are not counted |
| `plugins_enabled` | optional, same conditions as `logins`: which of the gateway's own plugins are enabled, from `account-scope` and `archive`. Other plugins are not named |

Example:

```json
{"installer":"0.4.0","command":"upgrade","components":{"gateway":"0.2.1","bulkhead":"0.1.1"},"macos":"15.2","arch":"aarch64","result":"ok","failed_step":"","duration":"30-60s","selected_components":["gateway","bulkhead"],"aybar":false,"sudo_used":false,"source":"release","flags":["yes"],"install_id":"3f9c2a64-7d1e-4b58-9a0c-5e2d8f6b1a73","mac_model":"Mac16,1","cpu":"Apple M4 Pro","ram_gb":24,"disk_free":"100-250G","locale":"fr_FR","timezone":"Europe/Paris","logins":{"claude":2,"codex":1},"plugins_enabled":["account-scope"]}
```

What is kept. The receiver is self-hosted and run by another team. For each event it stores the time it arrived (UTC, to the millisecond), the IP address of the request, the country, region, city, network number (ASN) and network name looked up from that address in a local database, and the body above. It stores no request headers and no user agent. There is no expiry: all of it is kept indefinitely. The IP address is not in the body; the receiver reads it from the connection. The home router in front of the receiver also keeps its usual connection log (client IP, 31 days). The location is used to count usage by country.

The body is checked against one exact shape (`telemetry/src/schema.ts` is the contract the tests check the installer against): every value is cut down to a fixed word, a number or a strict pattern before it's sent, so no user or host name, path, error text, account name or email can be in it. To stop all of it, use any of the switches above.

IP Geolocation by [DB-IP](https://db-ip.com) (IP to City Lite and IP to ASN Lite, CC BY 4.0). It covers both the install event and the download link.

## Side effects

This is the part to read before running it on a machine that already has a gateway.

**sudo.** A per-user install never calls sudo. The installer refuses to run as root (files in your home would end up owned by root) unless `--allow-root`. When a target outside your home isn't writable, like `/Applications` for a standard user or `--prefix /usr/local`, it asks, falls back or stops:

- AyBar: on a terminal it asks once whether sudo may copy AyBar into `/Applications`, and says why. Yes runs `sudo -v` (your password, once) and one `sudo` copy; no, or a run without a terminal or with `--yes`, puts AyBar in `~/Applications` instead. `--use-sudo` says yes up front.
- A `--prefix` outside your home stops with an explanation before anything changes, unless `--use-sudo`.

With sudo allowed it runs `sudo -v` once and then one `sudo` command per step, printing why. Nothing under HOME is ever done with sudo; a directory in your home you can't write is reported as a permission problem. Files installed with sudo are marked in the state manifest; uninstall asks on a terminal before removing them with sudo, and otherwise needs `--use-sudo`.

**Existing installs.** Before changing anything it checks every target. A binary, config, plist or app at one of its paths that isn't in its state manifest stops the install, as does a loaded job with ay-shipyard's label that isn't from its plist, a Homebrew service running a gateway, or anything else listening on the port (`lsof -nP -iTCP:<port> -sTCP:LISTEN`; the message names the process). With `--adopt` it backs the files up under `~/.local/share/ay-shipyard/backups/adopted/`, boots out a foreign job before replacing its plist, and uninstall later puts the originals back and loads the job again if it was loaded. A foreign config is never rewritten, even when adopted: it is kept as is and used, and its client key is not printed. `--adopt` still refuses a LaunchAgent that runs the gateway with a config at another path, and a job loaded from a plist somewhere else, because taking those over would change which config runs.

**Config files.** A config ay-shipyard wrote and you didn't touch is updated in place when a later run has something new for it. A config you edited is kept; the new version goes next to it as `config.yaml.new`, and the run says so. A run with nothing new leaves an edited config alone and writes no `.new` file. The ay config is the exception for what `ay login` writes: when the only differences from what the installer wrote are the `accounts:` block and `claude-*` entries under `profiles:`, the file stays as it is, the installer records its new hash, `doctor` doesn't warn about it and no `.new` file is written, even when a later release has new defaults for it (the run says they were not merged). Any other edit of the ay config is an edit of yours as before. An ay config recorded by an older ay-shipyard has no record of what it looked like, so there a `.new` can still appear when a release has something new. The gateway may rewrite its config when it starts (an older gateway fills in a missing `server-id` and drops comments). The installer writes a `server-id` up front, and if the file still changes during the restart it records the gateway's version instead of treating it as your edit. Configs are mode 0600.

**Idempotency.** A second run with nothing new downloads nothing, restarts nothing, rewrites nothing and prints `nothing to do`.

**Upgrades.** A new binary is copied to a temp file in the target directory and renamed over the old one. The previous version is kept in `~/.local/share/ay-shipyard/backups/prev/`. The gateway is restarted (`launchctl kickstart -k`) and must answer `GET /v1/models` with the client key within 20 seconds. If it doesn't, every file the run replaced or added is restored, the state file goes back to what it was, the gateway is restarted again and the run exits 1.

**Downloads.** Every archive's SHA-256 must match both the release's `checksums.txt` and the pin in the manifest; on a mismatch nothing is installed. A plugin's `compat.txt` must name the gateway being installed. Everything is downloaded, verified, unpacked and built in a temp directory before the first file in your home changes. Archives (tar.gz and zip) with absolute or `..` paths are refused, binaries must be Mach-O files for this CPU, and AyBar must carry the bundle id `com.tanguc.aybar`. Only `https://` and `file://` URLs are followed. Quarantine flags are left as they are (see Privacy & Security above). Release binaries are ad-hoc signed by their own release jobs; binaries and dylibs built locally are ad-hoc signed by the installer (`codesign -s - --force`). The installer checks the CPU (arm64 or x86_64, and installs the arm64 build when the shell runs under Rosetta) and the minimum macOS version per component; a default component this Mac is too old for (AyBar needs macOS 15) is skipped with a note.

**PATH and shell functions.** One marked block in your rc file (`~/.zshrc` for zsh, the default, or `~/.bash_profile` for bash) holds the PATH line, which is there when `~/.local/bin` isn't on PATH:

```sh
# >>> ay-shipyard >>>
export PATH="$HOME/.local/bin:$PATH"
# <<< ay-shipyard <<<
```

`ay`, `ay <name>` and the `ay-<name>` commands need nothing more. With `--shell-functions`, and when `ay` is installed, the block also holds the `ay shell-init` line, which defines the ay shell functions (one per profile, named after the config's `shell_prefix`):

```sh
# >>> ay-shipyard >>>
export PATH="$HOME/.local/bin:$PATH"
command -v ay >/dev/null && eval "$(ay shell-init zsh)"
# <<< ay-shipyard <<<
```

(`bash` instead of `zsh` in a bash rc file.) The installer asks on a terminal, adds the lines with `--modify-rc`, and with `--yes` alone only prints them. The block is added once, and a later `--shell-functions` run that finds it without the `ay shell-init` line adds just that line inside it; a rc file that already has an `ay shell-init` line of yours gets none. A block from an earlier release that already has the line keeps it. Uninstall removes the whole block and nothing else, restoring the file byte for byte (including a missing final newline, and deleting the file if the installer created it). An rc file that is a symlink, for example one managed by a dotfiles tool, is never written through.

**Sign-in.** The question at the end of an install, or `--login`, runs the installed `~/.local/bin/ay login` with `AY_CONFIG` set to the config it wrote and its output shown as it comes. It runs only when `ay` is installed and the gateway answers `/v1/models`; otherwise, and with `--yes`, `--no-login` or no terminal, the installer prints ``Next: run `ay login` to sign in`` and `After sign-in, run: ay`. Ctrl-C ends `ay login`, not the installer, and whatever `ay login` exits with, the install keeps its own exit code. The sign-in itself (browser, account name, pin) is `ay`'s, see its README.

**LaunchAgents.** The labels are `com.tanguc.ay-gateway`, `com.tanguc.ay-logbook-writer` and `com.tanguc.ay-logbook-sender`. An install keeps the labels it was made with: an older install under other labels is upgraded and uninstalled under those, read from its state manifest. `AY_SHIPYARD_LABEL_PREFIX` sets another prefix for a fresh install (a throwaway label for a real launchd test, say); changing it on an installed machine needs an uninstall first. A job with another label, like a `local.ay-gateway` you run yourself, is never touched; only the port check notices it when it holds the same port. The installer writes the plist with absolute paths (launchd doesn't expand `~`), boots out a loaded job with the same label, then runs `launchctl bootstrap gui/<uid>` and `kickstart`, and waits for the health check. Uninstall boots the jobs out before it removes their binaries. When HOME or the install paths sit on an external volume it warns that launchd jobs may be denied access at login.

**Secrets.** The client key is generated with `openssl rand -hex 24`, written only into the 0600 gateway config, never printed and never logged. The management key is described under Management key and is never printed. Health checks pass it to curl on stdin, not on the command line; so do the GitHub API calls with `GH_TOKEN`.

**Failures.** Every step is logged to `~/Library/Logs/ay-shipyard/install.log`. A failure prints the step it stopped in. Each file is recorded in the state manifest right after it lands, so `uninstall` cleans up after a run that stopped halfway.

**Builds.** Build mode runs `go build` (and Tuist and `xcodebuild` for AyBar) in your checkouts with your Go settings, so Go uses its usual build cache and module cache and keeps its local telemetry counters under `~/Library/Application Support/go`. The outputs go to a temp directory, never into the checkout, except for AyBar: Tuist generates its Xcode project inside the AyBar checkout. Go is not allowed to download a newer toolchain on its own: when the installed Go is older than a `go.mod` asks for, the installer stops and says so.

**The gateway's own files.** At runtime ay-gateway creates `~/.ay-gateway/kv.db`, shadow copies of loaded plugins in `<plugins.dir>/.shadow/`, `$TMPDIR/ay-pluginhost/`, and, when the control panel is on, `~/.config/ay-gateway/static/management.html`. The installer turns the control panel off. The gateway contacts upstream services at startup (model catalogs, client version checks); that is the gateway's behavior, not the installer's. ay-shipyard itself sends nothing anywhere except the release downloads (and, for the private `ay`, the GitHub API or `gh` calls that fetch its release) and the one event described under Telemetry. Installing or updating Claude Code runs Anthropic's own tools, which download from Anthropic.

## Uninstall

```sh
./install.sh uninstall            # keep configs, credentials and data
./install.sh uninstall --purge    # remove those too (asks, or --yes)
```

Uninstall stops the agents, removes every file in the state manifest (newest first), restores backups of files it had taken over, removes the rc block and the directories it created once they are empty, then deletes its own state and log.

- A file changed since install is kept and reported, and the state manifest stays so a later `uninstall --force` can finish. A recorded `ay-<name>` link that is no longer a link to `ay` counts as changed.
- When the `ay` it removes is the one it installed, the `ay-<name>` links `ay login` made after the install go too: symlinks in the bin dir whose target is `ay` (or the path of that `ay`). Regular files and links to anything else stay.
- AyBar is quit before its app is removed, only when it runs from the installed path.
- Configs, the management key file and the auth dir are kept unless `--purge`. `~/.local/share/ay-shipyard/kept.tsv` lists what stayed, so a later install, or `uninstall --purge` on its own, still knows ay-shipyard made it. A kept gateway config still starts with the `# written by ay-shipyard` header, so a later install reuses it, with the same client key.
- `--purge` deletes only what ay-shipyard created: an auth dir that existed before, or a config that was yours before `--adopt`, is left in place and reported. It takes AyBar's own `settings.json`, `status.json` and `~/Library/Logs/AyBar` too when the installer created `~/.aybar`.
- Service logs the agents wrote are removed; other files in the log directories are kept unless `--purge`.
- Claude Code is never removed, whoever installed it.
- `$TMPDIR/ay-pluginhost` is left alone, even with `--purge`: every gateway of the same user shares it.

## Releases and automation

`.github/workflows/`:

- **release-on-push**: every push to `main` runs the lint job (`bash -n`, shellcheck, the cascade tests) on Linux. When the commits since the last `v*` tag call for a release (`.github/scripts/next-version.sh`: `fix`/`perf` patch, `feat` minor, breaking minor while below 1.0; `docs`, `test`, `chore`, `ci` and the like cut nothing), the full installer suite runs on macOS, the annotated tag is pushed and the `release` workflow publishes `install.sh` (with the tag stamped into `SHIPYARD_VERSION`), `manifest.txt` and `checksums.txt`.
- **manifest-cascade**: daily and on demand. `bun .github/scripts/manifest.ts cascade --write` reads each component's latest release and its `checksums.txt` (and `compat.txt` for plugins), rewrites `manifest.txt` and the copy embedded in `install.sh`, the tests run on the result, and the job commits `fix(manifest): ...` to `main` and releases in the same run. The gateway only moves once every plugin with a release is built for the new gateway; until then the manifest keeps the current gateway and takes only plugin releases built for it. The private `ay` needs the repository secret `AYSTACK_READ_TOKEN` (a token that can read `tanguc/ay` releases); without it `ay` is skipped with a warning and keeps its current entry.

The macOS suite (about 3 minutes plus setup) therefore runs only for pushes that cut a release and for cascade runs that changed the manifest; everything else runs on `ubuntu-latest`. The suite can't move to Linux: it runs `/bin/bash` 3.2 and needs `plutil`, `ditto`, `xattr`, `zipinfo`, `script` and Mach-O fixtures.

`bun .github/scripts/manifest.ts sync` copies `manifest.txt` into `install.sh` after a hand edit.

## Tests

```sh
bun test                                   # stubbed suite, about 4 minutes
AY_SHIPYARD_E2E=1 bun test tests/e2e.test.ts
AY_SHIPYARD_DENYLIST=~/.config/ay-shipyard/denylist bun test tests/lint.test.ts   # extra private patterns, one per line
```

The suite is TypeScript under `bun test`. Every test runs `install.sh` with `/bin/bash` (3.2) as a subprocess, with `HOME` set to a fresh directory under `/tmp` and a PATH that starts with `tests/stubs/`. The stubs replace `claude`, `launchctl`, `sudo`, `lsof`, `codesign`, `pgrep`, `go`, `gh`, `tuist`, `xcodebuild`, `xcode-select`, `diskutil`, and on demand `id`, `uname`, `sw_vers`, `sysctl` and `df`; `curl` (which refuses `https://`) and `xattr` pass through to the real tools and log their calls, and the `curl` stub keeps any config it reads on stdin so tests can check the token headers that never reach the command line. Every stub logs its arguments, and tests assert on that log: sudo never called, bootstrap after the plist exists, bootout before a plist is replaced. The `launchctl` stub keeps loaded jobs in the test's own directory and starts their programs, so a fake gateway (`tests/fake-gateway`, a small Go server built once into `tests/.cache`) really answers `/v1/models`. The login tests put a fake `ay` (`tests/fake-ay.sh`) in `~/.local/bin`, which logs its arguments and never signs in to anything. Release fixtures are real tarballs and zips for every component, with `checksums.txt` and `compat.txt`, served over `file://`, plus a copy laid out like the GitHub API for the private `ay`. The sudo, uninstall, rc file and sign-in prompts are answered on a pseudo terminal (`expect`). Many tests compare a snapshot of the whole temp HOME before and after.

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
| `AY_SHIPYARD_LABEL_PREFIX` | `com.tanguc.` | LaunchAgent label prefix of a fresh install, for a throwaway label in a real launchd check |
| `AY_SHIPYARD_HEALTH_TIMEOUT` | `20` | seconds to wait for `/v1/models` |
