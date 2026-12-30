# What it changes on your Mac

What the installer does to your Mac, step by step. Read it before running it on a machine that already has a gateway.

## sudo

A per-user install never calls sudo. The installer refuses to run as root (files in your home would end up owned by root) unless `--allow-root`. When a target outside your home isn't writable, like `/Applications` for a standard user or `--prefix /usr/local`, it falls back or stops:

- ay-bar goes to `~/Applications` when `/Applications` isn't writable, and the run says so; open it with `open ~/Applications/ay-bar.app`. With `--use-sudo` it goes to `/Applications` with one `sudo` copy.
- An ay-bar that is in `/Applications` already, where you can't write, needs your Mac password for its update. On a terminal the run asks first. If you say no, use `--yes` or are not an administrator, that ay-bar stays as it is and everything else is updated. This is the only time the installer asks for your password without `--use-sudo`.
- A `--prefix` outside your home stops with an explanation before anything changes, unless `--use-sudo`.

With sudo allowed it runs `sudo -v` once and then one `sudo` command per step, printing why. Nothing under HOME is ever done with sudo; a directory in your home you can't write is reported as a permission problem. Files installed with sudo are marked in the state manifest; uninstall asks on a terminal before removing them with sudo, and otherwise needs `--use-sudo`.

## Existing installs

Before changing anything it checks every target. A binary, config, plist or app at one of its paths that isn't in its state manifest stops the install, as does a loaded job with ay-shipyard's label that isn't from its plist, a Homebrew service running a gateway, or anything else listening on the port (`lsof -nP -iTCP:<port> -sTCP:LISTEN`; the message names the process). `lsof` shows only your own processes, so it also tries to connect: a port held by another user of the Mac, such as their gateway, stops the install too. With `--adopt` it backs the files up under `~/.local/share/ay-shipyard/backups/adopted/`, boots out a foreign job before replacing its plist, and uninstall later puts the originals back and loads the job again if it was loaded. A foreign config is never rewritten, even when adopted: it is kept as is and used, and its client key is not printed. `--adopt` still refuses a LaunchAgent that runs the gateway with a config at another path, and a job loaded from a plist somewhere else, because taking those over would change which config runs.

An `AyBar.app` or `ay-bar.app` you put there yourself stops nothing: the run says that it stays, in one line.

## Replacing an older setup

When what is in the way is an older or hand-made AyStack, the installer offers to replace it: one question on a terminal (the default is no), and without a terminal a short message with the command. `--yes` doesn't answer that question. `--replace-old` does it without asking, `--replace-old --dry-run` lists every step, and `--verbose` adds the list of files to the message.

It stops the gateway on the port, then moves its programs, plugins, LaunchAgent, gateway config, ay config and ay-bar app to `~/.local/share/ay-shipyard/replaced/<date>/`, and the `ay-*` and `tosun-*` links to an `ay` with them. Then it installs as usual.

- Only a program named ay-gateway, tosun-gateway, cliproxyapi or cli-proxy-api that runs as you and serves the port is stopped. A Homebrew service is stopped with `brew services stop`. Any other program on the port stops the install.
- A config that is a link is moved as a link. The file it points to, in a dotfiles repo say, isn't touched. Neither is a config somewhere else that the old LaunchAgent names.
- The sign-ins in the `auth-dir` of the old gateway config are copied to `~/.ay-gateway` with mode 0600. When it already is that folder they stay where they are. `ay` can't make a command for a sign-in it didn't do itself, so run `ay login` once for each account.
- A gateway on another port keeps running. When it uses the same `ay-gateway` file, it starts with the new one after its next restart. The run says so, and also when the old ay config has several gateways or profiles, because the new one starts with the defaults.
- Scripts and links to other programs in the bin directory stay.

If anything fails before the new gateway answers, the files the run installed are removed, everything goes back and the old gateway is started again. Later, `restore` does the same: it uninstalls the new one, puts what it had at the same places into `newer/` in the backup, and starts the old gateway. A sign-in that was renewed meanwhile is copied back, because the older copy of it no longer works. `uninstall`, with `--purge` too, leaves the backup alone; delete the folder when you don't need it any more.

## Config files

A config ay-shipyard wrote and you didn't touch is updated in place when a later run has something new for it. A config you edited is kept; the new version goes next to it as `config.yaml.new`, and the run says so. A run with nothing new leaves an edited config alone and writes no `.new` file. What our own tools write does not count as your edit: `doctor` doesn't warn about it and no `.new` file appears for it.

- In the ay config that is the `accounts:` block, `default:`, `statusline:` and the `claude-*`, `codex-*`, `copilot-*` or `gemini-*` entries under `profiles:`, from `ay login` and `ay statusline`. The file stays as it is, even when a later release has new defaults for it (the run says they were not merged).
- In the gateway config that is `access.api-keys`, `plugins.require` and `plugins.configs.account-scope`, which `ay login` changes through the gateway. When a later run has something new for the file, it is updated and these parts stay.

Any other edit is yours. The same edit made by hand in one of these parts can't be told apart from ours, so it stays too. A config recorded by an older ay-shipyard may have no record of what it looked like, so there a `.new` can still appear when a release has something new.

An upgrade changes two things inside an ay config that is there, and says so: the [permissions key](components.md#permissions) and [model defaults](components.md#model-defaults) nobody changed. The previous file is put back if the upgrade fails.

 The gateway may rewrite its config when it starts (an older gateway fills in a missing `server-id` and drops comments). The installer writes a `server-id` up front, and if the file still changes during the restart it records the gateway's version instead of treating it as your edit. Configs are mode 0600.

## Idempotency

A second run with nothing new downloads nothing, restarts nothing, rewrites nothing and prints `nothing to do`.

## Upgrades

A new binary is copied to a temp file in the target directory and renamed over the old one. The previous version is kept in `~/.local/share/ay-shipyard/backups/prev/`. The gateway is restarted (`launchctl kickstart -k`) and must answer `GET /v1/models` with the client key within 20 seconds. If it doesn't, every file the run replaced or added is restored, the state file goes back to what it was, the gateway is restarted again and the run exits 1. ay-bar is updated only after the gateway answers.

### Usage from before an upgrade

ay-bar 0.7 shows the usage the gateway counted. With the logbook installed, the first upgrade to gateway 0.9.1 or later also adds what is in `~/.local/share/llm-archive/usage`, so the days before stay in ay-bar, with their cost. It runs `ay-gateway usage import --fill-cost` with all files, once. Coming from 0.9.0 it runs `--replace` first, because 0.9.0 counted cached tokens of OpenAI-style providers twice. If you imported with `--keep-unknown` back then, run `--replace` yourself with that option.

An import that fails or takes longer than 5 minutes doesn't stop the upgrade. The run prints the command, and the next run tries again. Repeating it counts nothing twice.

## Automatic updates

`ay` looks for a new version every hour and starts `install.sh install --unattended` in the background when there is one. That run updates what is installed from a release and older than the version in the manifest. It never adds, removes or downgrades a part, never touches one built from a checkout, and never asks, uses sudo or opens a browser. What it does goes to the install log.

- `ay` is replaced at any time. Open sessions keep the old file.
- The gateway and its plugins change together, and only when nobody uses the gateway: no request in its log for 10 minutes, and either no program connected to it other than ay-bar, or no open connection from the gateway to a provider and no byte moved in 60 seconds on the connections to it. The last rule is there because an open Claude Code window can keep its connection for minutes after its last answer. Lists that tools fetch by themselves (models, usage limits, the management API) and the connections of ay-bar don't count. It looks before the download, before the first change and right before the restart.
- An `ay` that needs a newer gateway (`ay.min_gateway` in the manifest) waits with it, and so does an ay-bar (`aybar.min_gateway`).
- ay-bar waits with the gateway, and while its window or panel is open. It opens again behind your other windows. In a folder you can't write to it stays as it is.

Everything the run can change is copied to `~/.local/share/ay-shipyard/auto-undo` first. When the new gateway doesn't answer, or `ay doctor` passed before and fails after, everything goes back and the versions go to `~/.local/share/ay-shipyard/auto-skip`, one `component version` per line, and aren't tried again. A gateway and its plugins are tried again as soon as one of them has a newer version. A run that is stopped puts everything back too. After a run that was killed, the next `install`, `uninstall` or `restore` does that before anything else.

`~/.local/share/ay-shipyard/auto-result` says how the last run ended:

| Line | Value |
| --- | --- |
| `at` | when, in unix seconds |
| `status` | `updated`, `nothing`, `busy` (try again later), `needs-user` (`ay upgrade` can do it), `rolled-back` or `failed` |
| `updated` | `component old new`, separated by commas |
| `waiting` | components that have a newer version and were not updated |
| `reason` | one word: `in-use`, `signed-out`, `window-open`, `locked`, `download`, `interrupted`, `not-writable`, `stopped`, `no-service`, `changed-files`, `not-ours`, `port-in-use`, `skipped`, `compat`, `macos`, `health`, `doctor`, `checksum`, `download-invalid`, `undo` or `install` |

Only one run of the installer works at a time, for each home. A run by hand waits for another one and says so. The lock is a file in the temporary folder of your user with the number and start time of the run, so one that was killed doesn't block the next.

## Downloads

Every archive's SHA-256 must match both the release's `checksums.txt` and the pin in the manifest; on a mismatch nothing is installed. A plugin's `compat.txt` must name the gateway being installed. Everything is downloaded, verified, unpacked and built in a temp directory before the first file in your home changes. Archives (tar.gz and zip) with absolute or `..` paths are refused, binaries must be Mach-O files for this CPU, and ay-bar must carry the bundle id `com.tanguc.aybar`. Every component is a plain download from its public GitHub release, and a GitHub token in your environment is not used. Only `https://` and `file://` URLs are followed. Quarantine flags are left as they are (see [approvals.md](approvals.md)). Release binaries are ad-hoc signed by their own release jobs; binaries and dylibs built locally are ad-hoc signed by the installer (`codesign -s - --force`). The installer checks the CPU (arm64 or x86_64, and installs the arm64 build when the shell runs under Rosetta) and the minimum macOS version per component; a default component this Mac is too old for (ay-bar needs macOS 15) is skipped with a note.

## PATH and shell functions

When `~/.local/bin` isn't on your `PATH`, one marked block adds it, in the startup files of the shell you use (`$SHELL`):

| Shell | File |
| --- | --- |
| zsh | `~/.zshrc`, or the one in `$ZDOTDIR` |
| bash | the first of `~/.bash_profile`, `~/.bash_login` and `~/.profile` that exists, else a new `~/.bash_profile`; and `~/.bashrc`, for terminals that don't start a login shell |
| fish | `conf.d/ay-shipyard.fish` in `~/.config/fish`, or in `$XDG_CONFIG_HOME/fish` |
| any other | nothing is written; the run ends with the line to add and the full path of the command |

A startup file that is a symlink is left alone too. In zsh and bash the block is:

```sh
# >>> ay-shipyard >>>
export PATH="$HOME/.local/bin:$PATH"
# <<< ay-shipyard <<<
```

`ay` and the `ay-*` commands need nothing more. With `--shell-functions`, and when `ay` is installed, the block also holds the `ay shell-init` line, which defines the ay shell functions (one per profile, named after the config's `shell_prefix`):

```sh
# >>> ay-shipyard >>>
export PATH="$HOME/.local/bin:$PATH"
command -v ay >/dev/null && eval "$(ay shell-init zsh)"
# <<< ay-shipyard <<<
```

(`bash` instead of `zsh` in a bash rc file.) `--no-modify-rc` prints the lines and writes nothing. fish has no `ay shell-init`; its commands work without it. The block is added once, and a later `--shell-functions` run that finds it without the `ay shell-init` line adds only that line inside it; a rc file that already has an `ay shell-init` line of yours gets none. A block from an earlier release that already has the line keeps it. Uninstall removes the whole block and nothing else, restoring the file byte for byte (including a missing final newline, and deleting the file if the installer created it). One exception: when `claude` is in `~/.local/bin` and no other line in your startup files adds that folder, the `PATH` line stays without the markers, so `claude` still works, and the run says so. An rc file that is a symlink, for example one managed by a dotfiles tool, is never written through.

## Sign-in

On a terminal the installer downloads `ay` first and lets it ask its questions (`ay setup ask`), before anything in your home changes. After the install it runs the sign-in (`ay setup login`) with `AY_CONFIG` set to the config it wrote. An `ay` older than 0.11.0, or a terminal that can't show the questions (`TERM=dumb`), gets plain questions instead: `Sign in to an account now?` at the end runs `ay login`.

An upgrade with accounts already signed in asks nothing. `--login PROVIDER` signs in without the question; signing in again to an account you have renews it and changes nothing else. The sign-in runs only when `ay` is installed and the gateway answers `/v1/models`; otherwise, and with `--yes`, `--no-login` or no terminal, it ends with the command that starts the account you have, or without one prints ``Next: run `ay login` to sign in`` and `After sign-in, run: ay, or the account's own command, such as ay-claude-work or ay-codex-work`. Ctrl-C there ends the sign-in, not the installer, and the install keeps its own exit code whatever the sign-in does. `--login gemini` stops the run before it changes anything unless `AY_ANTIGRAVITY_CLIENT_ID` and `AY_ANTIGRAVITY_CLIENT_SECRET` are set or the ay config already has a Gemini account.

## LaunchAgents

The labels are `com.tanguc.ay-gateway`, `com.tanguc.ay-logbook-writer` and `com.tanguc.ay-logbook-sender`. An install keeps the labels it was made with: an older install under other labels is upgraded and uninstalled under those, read from its state manifest. `AY_SHIPYARD_LABEL_PREFIX` sets another prefix for a fresh install (a throwaway label for a real launchd test, say); changing it on an installed machine needs an uninstall first. A job with another label, like a `local.ay-gateway` you run yourself, is left alone unless it holds the same port and you agree to [replace it](#replacing-an-older-setup). The installer writes the plist with absolute paths (launchd doesn't expand `~`), boots out a loaded job with the same label, then runs `launchctl bootstrap gui/<uid>` and `kickstart`, and waits for the health check. Uninstall boots the jobs out before it removes their binaries. When HOME or the install paths sit on an external volume it warns that launchd jobs may be denied access at login.

## Secrets

The client key is generated with `openssl rand -hex 24`, written only into the 0600 gateway config, never printed and never logged. The management key is described in [keys.md](keys.md) and is never printed. Health checks pass it to curl on stdin, not on the command line.

## Failures

Every step is logged to `~/Library/Logs/ay-shipyard/install.log`. A failure prints the step it stopped in. Each file is recorded in the state manifest right after it lands, so `uninstall` cleans up after a run that stopped halfway.

## Builds

Build mode runs `go build` (and Tuist and `xcodebuild` for ay-bar) in your checkouts with your Go settings, so Go uses its usual build cache and module cache and keeps its local telemetry counters under `~/Library/Application Support/go`. The outputs go to a temp directory, never into the checkout, except for ay-bar: Tuist generates its Xcode project inside the ay-bar checkout. Go is not allowed to download a newer toolchain on its own: when the installed Go is older than a `go.mod` asks for, the installer stops and says so.

## The gateway's own files

At runtime ay-gateway creates `~/.ay-gateway/kv.db`, shadow copies of loaded plugins in `<plugins.dir>/darwin/<arch>/.shadow/`, `$TMPDIR/ay-pluginhost/`, and, when the control panel is on, `~/.config/ay-gateway/static/management.html`. The installer turns the control panel off. The gateway contacts upstream services at startup (model catalogs, client version checks); that is the gateway's behavior, not the installer's. ay-shipyard itself sends nothing anywhere except the release downloads and what is described under [Telemetry](../README.md#telemetry): one event per run, and an error report when a run fails. Installing or updating Claude Code runs Anthropic's own tools, which download from Anthropic.

## Uninstall

```sh
./install.sh uninstall            # keep configs, credentials and data
./install.sh uninstall --purge    # remove those too (asks, or --yes)
```

Uninstall stops the agents, removes every file in the state manifest (newest first), restores backups of files it had taken over, removes the rc block (see [PATH](#path-and-shell-functions) for when its `PATH` line stays) and the directories it created once they are empty, then deletes its own state and log.

- An `ay` that has `ay mcp uninstall` runs it first, for at most a minute, so no dead server entry stays in Claude Code or Codex. Another server called ay is left alone.
- A file changed since install is kept and reported, and the state manifest stays so a later `uninstall --force` can finish. A recorded `ay-*` link that is no longer a link to `ay` counts as changed.
- When the `ay` it removes is the one it installed, the `ay-*` links `ay login` made after the install go too: symlinks in the bin dir whose target is `ay` (or the path of that `ay`). Regular files and links to anything else stay.
- ay-bar is quit before its app is removed, only when it runs from the installed path. An `AyBar.app` from an earlier ay-shipyard is removed the same way.
- Configs, the management key file and the auth dir are kept unless `--purge`. ay-bar's client key goes from the gateway config, and `~/.config/aybar/gateway.json` with it, unless you edited that file. `~/.local/share/ay-shipyard/kept.tsv` lists what stayed, so a later install, or `uninstall --purge` on its own, still knows ay-shipyard made it. A kept gateway config still starts with the `# written by ay-shipyard` header, so a later install reuses it, with the same client key.
- `--purge` deletes only what ay-shipyard created: an auth dir that existed before, or a config that was yours before `--adopt`, is left in place and reported. It takes ay-bar's own `settings.json`, `status.json`, `last-numbers.json` and its logs (`~/Library/Logs/AyBar`, `~/Library/Logs/ay-bar`) too when the installer created `~/.aybar`, and with them `~/Library/Application Support/AyBar/Probe` and the preferences (`defaults delete com.tanguc.aybar`). When the installer installed `ay`, `~/Library/Caches/ay` and `~/.config/ay/report-state.json` go, the notes `ay` keeps about its own errors and the reports it sent. The gateway's shadow copies of the plugins go as well. A plain uninstall keeps all of these; what `--purge` leaves is listed.
- Service logs the agents wrote are removed; other files in the log directories are kept unless `--purge`.
- Claude Code is never removed, whoever installed it.
- `$TMPDIR/ay-pluginhost` is left alone, even with `--purge`: every gateway of the same user shares it.
