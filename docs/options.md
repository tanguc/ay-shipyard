# Commands and flags

```
install.sh [install|uninstall|restore|status|doctor] [options]
```

`install` is the default. `restore` removes the new install and brings back the setup that `--replace-old` moved away (asks, or `--yes`). `status` lists what is installed and the state of each recorded LaunchAgent. `doctor` runs read-only checks: versions, Claude Code (a missing or old one is a warning), PATH, LaunchAgents loaded, the gateway answering `/v1/models` with the client key, the management key file and the management API, ay-bar's client key and what usage it sees, plugin signatures, quarantine flags not approved yet, files that changed since install (a changed config is a warning, any other file a failure). Neither `status` nor `doctor` writes anything, not even the log.

| Flag | Effect |
| --- | --- |
| `--components LIST` | comma-separated subset of `gateway,bulkhead,logbook,ay-bar,ay`; installed in that order whatever the order given |
| `--source release\|build` | `release` (default): components with a release are downloaded, the others built from checkouts. `build`: everything from checkouts |
| `--src-dir DIR` | parent of the checkouts: `DIR/ay-gateway`, `DIR/ay-bulkhead`, `DIR/ay-logbook`, `DIR/ay`, `DIR/ay-bar` (or `DIR/aybar`) |
| `--src NAME=PATH` | build one component from this checkout, even when it has a release; repeatable, wins over `--src-dir` |
| `--release-base-url URL` | a mirror of the releases, laid out as `URL/<repo>/v<version>/<asset>` (for example `URL/ay-gateway/v0.2.1/checksums.txt`); `https://` or `file://`. |
| `--manifest FILE` | a component manifest instead of the one built into the script |
| `--port N` | gateway port, default 8317, remembered for later runs |
| `--prefix DIR` | binaries in `DIR/bin`, plugins in `DIR/share/ay-gateway/plugins`, default `~/.local`; remembered, and changing it needs an uninstall first |
| `--logbook-receiver H` | `user@IP` of the logbook receiver; adds the logbook to the default components |
| `--ask-permissions` | write `skip_permissions: false` into a new ay config, so Claude Code uses its own permission mode; without this flag it runs commands and edits files without asking (see [Permissions](components.md#permissions)) |
| `--new-management-key` | make a new management key when its file is gone (see [keys.md](keys.md)) |
| `--new-ay-bar-key` | give ay-bar a new client key of its own, also in place of a `gateway.json` you wrote (see [keys.md](keys.md#ay-bars-key)) |
| `--dry-run` | print every action and change nothing: no download, no build, no file, no log, no launchctl call that changes state |
| `--yes` | never prompt (no sign-in question either); installs or updates Claude Code when needed; confirms `--purge`; adds the PATH block like any install, turns the permission prompts off like any install and never agrees to sudo |
| `--no-modify-rc` | don't add `~/.local/bin` to your shell's startup files; print the line instead (see [PATH](behavior.md#path-and-shell-functions)) |
| `--modify-rc` | what an install does anyway; accepted for older scripts |
| `--shell-functions` | also put the `ay shell-init` line, which defines the ay shell functions, in that block; `ay` and the `ay-*` commands don't need them |
| `--no-claude-code` | don't offer to install or update Claude Code |
| `--no-login` | don't ask to sign in to an account at the end |
| `--login PROVIDER` | at the end run `ay login --provider PROVIDER --yes` without asking; `claude`, `codex` or `copilot`. `gemini` works only with a Google OAuth client of your own in `AY_ANTIGRAVITY_CLIENT_ID` and `AY_ANTIGRAVITY_CLIENT_SECRET` |
| `--host HOST` | with `--login copilot`: the GitHub the account is on, `github.com` (default) or your company's such as `acme.ghe.com`. A copied page address is cut to its host and never logged. Needs ay 0.11.0 or later |
| `--no-service` | write no LaunchAgents; the gateway is started by you |
| `--adopt` | take over files of an install ay-shipyard didn't make, after backing them up |
| `--replace-old` | move an older AyStack that ay-shipyard didn't make to a backup, install the new one and keep the sign-ins (see [behavior.md](behavior.md#replacing-an-older-setup)); not together with `--adopt` |
| `--unattended` | what `ay` runs in the background to update itself: only newer versions of what is installed, no question, no sudo (see [behavior.md](behavior.md#automatic-updates)). Refuses to run with `--use-sudo`, `--force`, `--adopt`, `--replace-old`, `--purge`, `--dry-run`, `--login` and the options for checkouts |
| `--verbose` | when an older setup is in the way, list every file |
| `--force` | replace or remove files ay-shipyard wrote that were changed since |
| `--purge` | uninstall also removes configs, credentials and data |
| `--use-sudo` | allow sudo for a target outside your home that you can't write |
| `--allow-root` | run as root anyway |
| `--no-telemetry` | send no install statistics and no error reports. An install also writes `~/.config/ay/no-telemetry`, so later runs without the option and `ay` send nothing either, until you delete that file (see [Telemetry](../README.md#telemetry)) |

Exit codes: 0 done, 1 failed while changing things (the state manifest lists what is there, `uninstall` removes it), 2 usage error, 3 refused before changing anything. `--unattended` exits with 0 when it updated something or there was nothing to update, 75 when it could not now, 1 when it failed or went back.

## Environment variables

| Variable | Default | Use |
| --- | --- | --- |
| `AY_TELEMETRY`, `DO_NOT_TRACK` | unset | `AY_TELEMETRY=0` or `DO_NOT_TRACK=1` turns the install statistics and the [error reports](../README.md#error-reports) off while it is set (see [Telemetry](../README.md#telemetry)) |
| `AY_SHIPYARD_HEALTH_TIMEOUT` | `20` | seconds to wait for the gateway to answer `/v1/models` |
| `AY_SHIPYARD_LOCK_WAIT` | `180` | seconds a run waits for another one to finish |
| `AY_SHIPYARD_IDLE_WAIT` | `60` | seconds `--unattended` watches open connections before it restarts the gateway |
| `AY_SHIPYARD_IMPORT_LIMIT` | `300` | seconds one import of Logbook's usage files may take (see [behavior.md](behavior.md#usage-from-before-an-upgrade)) |
| `AY_SHIPYARD_MCP_LIMIT` | `60` | seconds `ay mcp uninstall` may take during an uninstall |
| `AY_SHIPYARD_APPLICATIONS_DIR` | `/Applications` | where ay-bar goes when writable |
| `AY_SHIPYARD_LABEL_PREFIX` | `com.tanguc.` | LaunchAgent label prefix of a fresh install |
