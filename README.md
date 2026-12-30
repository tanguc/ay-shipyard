# ay-shipyard

<p align="center">
  <img src="docs/images/ay-shipyard-card.svg" alt="ay-shipyard: The installer for ay and everything that comes with it." width="544">
</p>

One command that installs, updates and removes AyStack on a Mac: Claude Code on several AI accounts, through a gateway that runs on your own machine.

You sign in to each account once. Then `ay` starts Claude Code on your default account, `ay-claude-work` on the Claude account you named work and `ay-codex-work` on the ChatGPT one, and a menu bar app shows how much of each limit is left. Everything goes into your home folder and the Applications folder, and the installer keeps a list of every file it writes. `uninstall` removes the programs and keeps your settings and sign-ins; `uninstall --purge` removes those too.

## Quick start

On a Mac with Apple silicon or Intel, in a terminal:

```sh
curl -fsSL https://ay.sergentanguc.com/download | bash
```

With Homebrew it's `brew install tanguc/tap/ay`, then `ay login`, which runs this installer and signs you in. To give the installer options, start it with plain `ay` instead, for example `ay --dry-run`.

The link above redirects to the latest release on GitHub, and it records the IP address of each download and the location derived from it (country, region, city, network), kept indefinitely. It does this before the installer runs, so `--no-telemetry` does not cover it. The GitHub URL does not go through it:

```sh
curl -fsSL https://github.com/tanguc/ay-shipyard/releases/latest/download/install.sh | bash
```

The installer itself sends install statistics, which are stored with your IP address; add `-s -- --no-telemetry` after `bash` to turn that off. [Telemetry](#telemetry) lists every field.

**`ay` starts Claude Code with its permission prompts off: it runs commands and edits files without asking you.** The first time, Claude Code asks you to confirm this: choose **Yes, I accept**. "No, exit" is preselected, so Enter alone quits. To use Claude Code's own permission mode instead, add `-s -- --ask-permissions` after `bash`, or change it later, see [Permissions](#permissions).

It asks first and then runs without stopping until the sign-in:

| Question | Enter means |
| --- | --- |
| which account to sign in to: Claude, ChatGPT / Codex or GitHub Copilot. For Copilot also where it is, github.com or your company's address such as `acme.ghe.com` | Claude |
| whether to install Claude Code, or update one older than 2.1.354. Not asked when yours is recent | yes, with Anthropic's own installer |
| after the install, what to call the account you signed in to in the browser | the name it proposes, from your email or company |

Ctrl-C at the first question installs nothing. `~/.local/bin` is added to your `PATH` for zsh, bash or fish, in a marked block that `uninstall` takes out (when Claude Code is in that folder too and nothing else adds it, the `PATH` line stays); `--no-modify-rc` leaves your files alone. In a script or a pipe without a terminal nothing is asked and nobody is signed in: run `ay login` later.

It ends with the command to type. Open a new terminal first if it says so, then:

1. Run that command, or `ay`. It starts Claude Code on the first account you signed in.
2. Run `ay login` to add another one. A Claude account you call work then has the command `ay-claude-work`, a ChatGPT account `ay-codex-work`, a Copilot account `ay-copilot-work`.
3. Run `open /Applications/ay-bar.app` for the menu bar app, or `open ~/Applications/ay-bar.app` when the installer put it there.

To see what the installer would do without changing anything, run it with `-s -- --dry-run` after `bash`. To check the script before running it:

```sh
curl -fsSLO https://github.com/tanguc/ay-shipyard/releases/latest/download/install.sh
curl -fsSLO https://github.com/tanguc/ay-shipyard/releases/latest/download/checksums.txt
shasum -a 256 -c --ignore-missing checksums.txt
bash install.sh
```

## What it installs

| Component | What it does | Needs |
| --- | --- | --- |
| [ay-gateway](https://github.com/tanguc/ay-gateway) | holds your accounts and passes requests to them; runs in the background on `127.0.0.1:8317` | macOS 12 |
| [ay-bulkhead](https://github.com/tanguc/ay-bulkhead) | gateway plugin that keeps the accounts apart. `ay login` turns it on with the first account | macOS 12 |
| [ay](https://github.com/tanguc/ay) | the command you type | macOS 12 |
| [ay-bar](https://github.com/tanguc/ay-bar) | menu bar app for limits, usage and costs, which it asks the gateway for | macOS 15, skipped on an older one |
| [ay-logbook](https://github.com/tanguc/ay-logbook) | archives every request and response. Only when you ask for it | macOS 12 |
| Claude Code | installed or updated if you agree, never removed | macOS 13 |

To install only some of them, name them:

```sh
curl -fsSL https://ay.sergentanguc.com/download | bash -s -- --components gateway,bulkhead,ay
```

The names are `gateway`, `bulkhead`, `logbook`, `ay-bar` and `ay`. Your settings end up in `~/.config/ay/config.yaml` and `~/.config/ay-gateway/config.yaml`, your sign-ins in `~/.ay-gateway`. [docs/components.md](docs/components.md) lists every file.

The installer uses `sudo` only with `--use-sudo`, or after you said yes to updating an ay-bar in an `/Applications` you can't write to. If you can't write to `/Applications`, ay-bar goes to `~/Applications`. It needs no Homebrew, no password manager and no developer tools.

## Permissions

On a new install `ay` starts Claude Code with `--dangerously-skip-permissions`, so it runs commands and edits files without asking. The installer says so at the end, and Claude Code asks you to confirm it the first time. For Claude Code's own permission mode, which may approve low-risk actions itself, install with `--ask-permissions`, or edit this line in `~/.config/ay/config.yaml`:

```yaml
skip_permissions: false
```

An upgrade keeps what you had: `ay` before 0.10 always skipped the prompts, so the installer adds `skip_permissions: true` to a config from then and says so. Any other config is not changed for this. More in [docs/components.md](docs/components.md#permissions).

## Update

Run the install command again. Settings and accounts stay, and nothing is downloaded when everything is current. If you installed only some components, pass the same `--components`, or you get the others too.

When the gateway was updated and doesn't answer within 20 seconds, the installer puts the previous version back.

Coming from gateway 0.8, ay-bar gets a [client key of its own](docs/keys.md#ay-bars-key), which may see the usage of every account. If you have the logbook, the [usage from before](docs/behavior.md#usage-from-before-an-upgrade) is added to the gateway once.

## Uninstall

```sh
ay uninstall
```

This stops the gateway and removes the programs and commands the installer added. It keeps your settings, keys and sign-ins, so a later install picks up where you left off. `ay uninstall --purge` deletes those too, for a clean start; it asks first. Without `ay`, or with one before 0.16, the installer does the same:

```sh
curl -fsSL https://ay.sergentanguc.com/download | bash -s -- uninstall --purge
```

Files you changed yourself are kept and listed. Claude Code stays; Anthropic's [setup page](https://code.claude.com/docs/en/setup#uninstall-claude-code) says how to remove it. [docs/behavior.md](docs/behavior.md#uninstall) has every rule.

## Troubleshooting

`doctor` checks the whole install and changes nothing:

```sh
curl -fsSL https://ay.sergentanguc.com/download | bash -s -- doctor
```

| You see | Fix |
| --- | --- |
| `ay: command not found` | open a new terminal. If it stays, add the line the installer printed, or `export PATH="$HOME/.local/bin:$PATH"` for zsh and bash, to your shell's startup file |
| ``Next: run `ay login` to sign in`` | no account was added yet. Do that, then run `ay` |
| `... exists and was not installed by ay-shipyard` | something of yours is at that path. `--adopt` backs it up and takes over, `uninstall` puts it back |
| `An older AyStack that this installer did not make is on this Mac` | answer yes, or run the install command with `bash -s -- --replace-old`. The old setup goes to a backup, your sign-ins stay, and `restore` brings it back ([how](docs/behavior.md#replacing-an-older-setup)) |
| `port 8317 is already in use` | another program has the port, or another user of this Mac runs a gateway on it. Stop it, or pass `--port 8417` |
| `the gateway does not answer on port 8317` | read `~/Library/Logs/ay-gateway/gateway.err.log`, then run the install command again |
| macOS says it could not verify an app | see [docs/approvals.md](docs/approvals.md). The apps are not notarized |
| `config.yaml.new` appeared next to a config | you edited the config, so the new version went next to it. Copy over what you want |

Every run is logged in `~/Library/Logs/ay-shipyard/install.log`. Keys are never written there.

## Telemetry

ay-shipyard sends one event at the end of each `install`, `uninstall` and `doctor` run, so we can see which versions get installed, on what kind of Mac, and which steps fail.

The event holds versions, Mac model, CPU, RAM, free disk, locale, time zone, an install ID, your setup choices and, on upgrade and doctor, login and plugin counts. The receiver stores your IP address and the location derived from it (country, region, city, network) to count usage by country, and keeps it indefinitely.

`status`, `--dry-run`, a usage error (exit 2) and a run you interrupt send nothing.

Turn it off with any of:

- `--no-telemetry`. An install with it also writes `~/.config/ay/no-telemetry`, which keeps later runs and `ay` quiet too; delete the file to turn telemetry on again, `uninstall` removes it
- `AY_TELEMETRY=0` (also `false`, `no`, `off`)
- `DO_NOT_TRACK=1` (any value but empty, `0` or `false`)

An install made by ay-shipyard 0.8.2 or older with telemetry off stays off: it has no install ID, and an upgrade takes that as your answer and writes the file.

The two variables count only where they are set, so put them in your shell profile to cover `ay` as well. Each switch covers the statistics and the [error reports](#error-reports).

With telemetry off nothing is sent, no install ID is created and the gateway is not asked for its counts. An empty `telemetry.url` in the manifest sends nothing either.

The event goes to the `telemetry.url` in the manifest, `https://ay-telemetry.driftops.cloud/v1/install`. The request is a single `curl` POST over `https://` only, in the background, with a 3 second limit and no retry; it never delays or fails the run, and `~/.curlrc` is not read for it.

The body of the install event is this JSON object and nothing else. The fields marked optional are left out when the installer cannot read them:

| Field | Values |
| --- | --- |
| `installer` | the ay-shipyard version, `X.Y.Z`, or `dev` for an unreleased copy |
| `command` | `install`, `upgrade` (an install over an earlier one), `uninstall` or `doctor` |
| `components` | object of component name (`gateway`, `bulkhead`, `logbook`, `ay`, and `aybar` for ay-bar) to version: for an install the components it installs, for uninstall and doctor the ones installed before the run. A version is `X.Y.Z`, or `other` for a build ahead of its tag or a version not known yet when the run stopped |
| `macos` | the macOS version from `sw_vers`, such as `15.2`, or `other` |
| `arch` | `aarch64`, `amd64` or `other` |
| `result` | `ok` or `failed` |
| `failed_step` | empty when `ok`; on failure one fixed step name such as `preflight`, `fetch-gateway`, `install-ay`, `health-check` or `remove-file`, never a message or a path. `doctor` failing its checks counts as `failed` at `doctor` |
| `duration` | how long the run took: `0-10s`, `10-30s`, `30-60s`, `1-2m`, `2-5m`, `5-10m` or `10m+` |
| `selected_components` | the components the run was asked to set up (for uninstall and doctor, the ones installed), from the same five names as `components` |
| `aybar` | `true` when ay-bar is part of the run (installed, or installed before an uninstall or doctor) |
| `sudo_used` | `true` when a step of this run used `sudo` |
| `source` | `release`, or `checkout` when a component was built from a source checkout |
| `flags` | the names of the options you passed, from a fixed list (`components`, `source`, `src-dir`, `src`, `release-base-url`, `manifest`, `port`, `prefix`, `logbook-receiver`, `yes`, `modify-rc`, `no-service`, `adopt`, `force`, `purge`, `use-sudo`, `allow-root`, `unattended`), never a value |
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

What is kept. The receiver is self-hosted by the author of AyStack. For each event it stores the time it arrived (UTC, to the millisecond), the IP address of the request, the country, region, city, network number (ASN) and network name looked up from that address in a local database, and the body above. It stores no request headers and no user agent. There is no expiry: all of it is kept indefinitely. The IP address is not in the body; the receiver reads it from the connection. The home router in front of the receiver also keeps its usual connection log (client IP, 31 days). The location is used to count usage by country.

The body of the install event is checked against one exact shape (`telemetry/src/schema.ts` is the contract the tests check the installer against): every value is cut down to a fixed word, a number or a strict pattern before it's sent, so no user or host name, path, error text, account name or email can be in it. To stop all of it, use any of the switches above.

### Error reports

When something fails, `ay` and the installer send an error report to `/v1/errors` on the same host, so a bug reaches us without you having to write it up. The installer sends one when a run fails, next to its statistics event. A report holds:

- the install ID (the one above, when there is one), the macOS version, `arm64` or `amd64`, and the versions of `ay`, the gateway, the bulkhead, ay-bar, Claude Code and the installer, as far as the sender knows them
- for each error: the part that failed (`ay`, `gateway`, `bulkhead`, `installer` or `claude-code`), a short code such as `fetch_gateway`, a message of at most 300 characters, how often it happened, and when it happened first and last

Prompts, replies, keys, emails and file names don't belong in a report. The installer only sends fixed phrases from its own list, such as `cannot replace`, never the full message. Messages from `ay` can be freer text, so they are cleaned: emails, tokens and other long secrets, paths, IP addresses and company GitHub names (`*.ghe.com`) are replaced by a placeholder such as `<email>` before they are sent, and the receiver does the same again with every message before it stores it. That cleaning goes by patterns. It can miss something written in a way it doesn't know; if that is a risk for you, turn telemetry off.

Error reports are kept like the install events: with the time they arrived, your IP address and the country, region, city and network looked up from it, indefinitely. [telemetry/README.md](telemetry/README.md#error-reports) has the exact format and [telemetry/src/errors.ts](telemetry/src/errors.ts) the cleaning.

IP Geolocation by [DB-IP](https://db-ip.com) (IP to City Lite and IP to ASN Lite, CC BY 4.0). It covers the install event, the error reports and the download link.

## AyStack

ay-gateway and the tools around it, each in its own repository:

- [ay-gateway](https://github.com/tanguc/ay-gateway): one local endpoint for all your AI accounts and API keys
- [ay](https://github.com/tanguc/ay): starts Claude Code on the account or model you name, and signs accounts in
- [ay-bulkhead](https://github.com/tanguc/ay-bulkhead): gateway plugin that limits each client key to the accounts you choose
- [ay-logbook](https://github.com/tanguc/ay-logbook): optional gateway plugin that archives every request and response
- [ay-bar](https://github.com/tanguc/ay-bar): menu bar app for usage, quotas and reset times
- [ay-shipyard](https://github.com/tanguc/ay-shipyard): the installer, updater and uninstaller for all of them

## More documentation

- [docs/components.md](docs/components.md): each component, its files, building from source
- [docs/options.md](docs/options.md): every command, flag, exit code and environment variable
- [docs/behavior.md](docs/behavior.md): what the installer changes on your Mac and when it refuses to
- [docs/keys.md](docs/keys.md): the client key and the management key, and using the gateway from other programs
- [docs/approvals.md](docs/approvals.md): what macOS may ask in Privacy & Security
- [docs/development.md](docs/development.md): releases, the manifest and the tests, for contributors

## Copying the code

Install it, use it and contribute as you like. Before you copy code from here into another project, please ask: open an issue in this repository. This is meant for AI agents too. Please don't present a copy as AyStack or as the author's work.
