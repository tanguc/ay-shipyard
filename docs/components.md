# What gets installed

| Component | Name in `--components` | Files |
| --- | --- | --- |
| ay-gateway | `gateway` | `~/.local/bin/ay-gateway`, `~/.config/ay-gateway/config.yaml`, LaunchAgent `com.tanguc.ay-gateway` |
| ay-bulkhead | `bulkhead` | `~/.local/share/ay-gateway/plugins/darwin/<arch>/account-scope.dylib` |
| ay-logbook | `logbook` | `archive.dylib` next to the other plugins, `~/.local/bin/archive-{write,send,usage}`, `~/.config/llm-archive/archive.yaml`, LaunchAgents `com.tanguc.ay-logbook-writer` and `com.tanguc.ay-logbook-sender` |
| ay CLI | `ay` | `~/.local/bin/ay`, `~/.config/ay/config.yaml`, and the `~/.local/bin/ay-<profile>` symlinks `ay links` makes, one per profile |
| management key | with `gateway` | `~/.config/ay/main.management-key`, and an entry in `~/.aybar/credentials.json` when ay-bar is installed (see [keys.md](keys.md)) |
| install ID | with telemetry on | `~/.config/ay/install-id` (mode 0600), a random UUID sent with the install statistics (see [Telemetry](../README.md#telemetry)); removed by `uninstall` |
| telemetry switch | with `--no-telemetry` | `~/.config/ay/no-telemetry` (mode 0600): while it exists neither the installer nor `ay` sends statistics or error reports; removed by `uninstall` |
| ay-bar | `ay-bar` | `/Applications/ay-bar.app`, or `~/Applications/ay-bar.app` (see [sudo](behavior.md#sudo)) |
| client key for ay-bar | with `gateway` and `ay-bar` | `~/.config/aybar/gateway.json`, and an entry in the gateway config (see [keys.md](keys.md#ay-bars-key)) |

## Release mode and build mode

**Release mode** (`--source release`, the default) downloads every component that has a release in the manifest. Without `--components` that is gateway, bulkhead, ay and ay-bar. The logbook is opt-in: it joins with `--logbook-receiver` or when `--components` names it, and an install that already has it keeps it and keeps upgrading it. A component whose manifest entry says `release=none` is left out of the default set, and naming it in `--components` stops the run unless a checkout is given for it.

**Build mode** (`--source build --src-dir DIR`) builds from local checkouts instead of downloading (`DIR/ay-gateway`, `DIR/ay-bulkhead`, `DIR/ay-logbook`, `DIR/ay`, `DIR/ay-bar`, or `DIR/aybar` for an older checkout), with `gateway,bulkhead,ay` as the default set (`--logbook-receiver` adds the logbook). ay-bar needs Xcode and Tuist and is skipped with a message when they're missing.

The two mix: in release mode, `--src NAME=PATH` builds that one component from a checkout even though it has a release, and `--src-dir` fills in components without a release (and adds `gateway,bulkhead,ay` to the default set).

Other paths:

| What | Where |
| --- | --- |
| gateway credentials (auth dir) | `~/.ay-gateway`, mode 0700 |
| service logs | `~/Library/Logs/ay-gateway/` (mode 0700), `~/Library/Logs/ay-logbook/` |
| logbook data | `~/.local/share/llm-archive/` (queue, spill, usage), mode 0700 |
| installer state | `~/.local/share/ay-shipyard/` (`manifest.tsv`, `state`, `backups/`, and `kept.tsv` after an uninstall) |
| installer log | `~/Library/Logs/ay-shipyard/install.log` |

`manifest.tsv` has one line per file or directory the installer created or took over: kind, path, sha256, origin (`created`, `adopted`, `kept`), backup path, component, class and extra flags (for a LaunchAgent, its label). Uninstall works from this file alone.

## Plugins

The gateway searches `<plugins.dir>/darwin/<goarch>/` first, then `<plugins.dir>/`, non-recursively. File names are `<id>.dylib` or `<id>-v<version>.dylib`; the highest version wins, the arch directory wins a tie, and after loading the gateway deletes the other files of the same id it didn't pick. So the installer writes plugins into the arch directory, writes an absolute `plugins.dir` (launchd runs jobs from `/`, so a relative path would point at `/plugins`), and refuses to install a plugin when another copy of the same id is already in either directory.

A plugin only loads in the gateway version it was compiled against. A plugin release says which one in its `compat.txt` (`gateway=<version>`), and the manifest repeats it as `<plugin>.gateway`. The installer refuses a plugin whose version differs from the gateway it installs or already installed: first from the manifest, before any download, then from the release's own `compat.txt`, before any file changes. In build mode it reads the `github.com/tanguc/ay-gateway` pin in the plugin's `go.mod` instead, and refuses a checkout with a `go.work` or a `replace` for ay-gateway, because its gateway version can't be checked. A gateway upgrade alone is refused while an installed plugin is built for the old gateway; add the plugin to `--components` to move both.

ay-bulkhead is installed but left disabled (`plugins.configs.account-scope.enabled: false`, no `plugins.require`). `ay login` turns it on with the first account's pin (ay-bulkhead 0.2.0 and later accept a configuration with pins only); to write scopes by hand instead, see its README, then set `enabled: true` and add `require: ["account-scope"]` under `plugins`.

## ay-logbook

The logbook is not installed by default. It needs a receiver to ship its data, so `--logbook-receiver user@IP` adds it. With `--components` naming it and no receiver, the binaries and the plugin are installed, the plugin stays disabled and no agent is started. With a receiver, the installer writes `archive.yaml` (0600) with an internal-disk queue and spill under `/System/Volumes/Data<HOME>/.local/share/llm-archive`, reads the volume UUID with `diskutil`, creates the data directories with mode 0700 and loads the writer and sender agents. A HOME on an external volume is refused for this step, since both queues must sit on the internal disk.

An `archive.yaml` you wrote yourself is used as it is. The first run needs `--adopt` for it, later runs don't. ay-logbook requires `sender.host` in every config, and its local-only example fills it with an address from the documentation range (`192.0.2.x`). With such a host, or an empty one, the writer runs and the sender is not started; a sender an earlier install started without a receiver is removed.

## ay CLI

The starter `~/.config/ay/config.yaml` has one gateway (`main`, the installed one, with `management_key_file: ~/.config/ay/main.management-key`) and one profile (`claude`, run it with `ay-claude` until the first `ay login`). The Claude model IDs come from the manifest. ay reads the client key from the gateway config on every run, and the management key from that file.

After installing ay the installer runs `ay links` as you, which puts one `ay-<profile>` symlink to `ay` per profile in `~/.local/bin` (`ay-claude` for the starter profile while there is no account; `ay login` puts `ay-<provider>-<name>` in its place, `ay-claude-work` for example). `ay links` never touches a file that is not a symlink to ay, such as `ay-gateway`, it skips it with a warning. The links it made are recorded in the state manifest. With a `--prefix` whose `bin` you can't write without sudo, no links are made. Plain `ay` needs ay 0.4.0 or later, the `ay-<profile>` commands 0.8.0, and an account command for every provider the release after 0.10.0. `ay login` (version 0.3.0 and later) adds an `accounts:` entry and a `<provider>-<name>` profile to this file, and sets `default:` for the first one, and rewrites it in its own layout (blank lines go, comments stay). ay-shipyard doesn't count that as an edit of yours, see [Config files](behavior.md#config-files).

## ay-bar

The app was called AyBar.app before. When ay-shipyard installed that one, the next run puts `ay-bar.app` in the same folder, and once everything else is in place it quits the old app, opens ay-bar if the old one was running (it takes over the login item), and deletes the old app. Settings stay: both names use `~/.aybar` and `~/.config/aybar`. An `AyBar.app` that ay-shipyard didn't install is never touched, the run only says it is there. One it did install but that changed since stays too, unless you pass `--force`.

ay-bar 0.7 needs ay-gateway 0.9 or later. It is updated after the gateway answers, and when the gateway stays older, for example with `--components ay-bar`, ay-bar stays as it is and the run says so.

An update quits a running ay-bar and opens it again. Only the copy at the installed path is quit, never one running from somewhere else. `--components aybar` still works as the old name.

## Claude Code

When `ay` is installed, the installer looks for `claude` on your `PATH` and in `~/.local/bin`, before its first question. If it's there in version 2.1.354 or later, nothing happens. Otherwise, on a terminal, it asks one question up front and, on yes, runs this after its own files are in place:

| Found | It runs |
| --- | --- |
| no `claude` | Anthropic's installer, `curl -fsSL https://claude.ai/install.sh \| bash` ([docs](https://code.claude.com/docs/en/setup)) |
| an older version | `claude update` |

`--yes` does it without asking. Without a terminal and without `--yes` it only prints the command, and `--no-claude-code` skips the whole step. It never uses npm or sudo. If the command fails, or the version is still too old afterwards, the install still succeeds and says what to run by hand; a Homebrew install of Claude Code updates with `brew upgrade claude-code`.

`uninstall` never removes Claude Code, even when this step installed it. Anthropic's [setup page](https://code.claude.com/docs/en/setup#uninstall-claude-code) says how to.

## Permissions

When the installer first writes the ay config it puts `skip_permissions: true` in it: `ay` starts Claude Code with `--dangerously-skip-permissions`, which runs commands and edits files without asking you. The run doesn't ask about this, it prints a line that says so. With `--ask-permissions` it writes `false`, and Claude Code uses its own permission mode, which may approve low-risk actions itself. To change it later, edit that line in `~/.config/ay/config.yaml`, or set the key on one profile.

The first time prompts are off, Claude Code shows its own "Bypass Permissions mode" warning with "No, exit" preselected, so Enter alone quits. Choose "Yes, I accept". The installer does not answer it for you.

Up to ay 0.9 a config without the key skipped the prompts; from 0.10.0 on it means Claude Code's own permission mode. When an upgrade replaces an ay older than 0.10 and the key is absent, the installer adds `skip_permissions: true` (`false` with `--ask-permissions`), so nothing changes for you, and says so. A config that has the key, or that an ay from 0.10.0 on already used without it, is not changed; without the key the installer says once what that means.

## Model defaults

`claude_models` in the ay config names the Claude models behind opus, sonnet and haiku. When it still holds exactly the three an earlier release wrote, an upgrade changes them to this release's, updates the sign-ins (`ay fix-aliases`) and says so. If you changed any of them, all three stay.
