# Telemetry contracts

Two payloads: the install event described first, and the [error reports](#error-reports) that `ay` and a failed installer run send.

`install.sh` sends one event at the end of an `install`, `uninstall` or `doctor` run. The main README (Telemetry) says what is sent, shows the notice the installer prints, and how to turn it off. This folder holds the payload contract the installer tests check against.

- `src/schema.ts` defines the only accepted payload: the required fields below, the optional ones, no other field, every value from a fixed list, a number or a strict pattern, at most 2 KiB (`MAX_BODY`). `validate()` checks a parsed object and `validateBody()` the raw body, size included. `schema.test.ts` tests them, and `tests/telemetry.test.ts` validates what real installer runs send.
- The event is a `POST` of `application/json` to the `telemetry.url` in `manifest.txt` (`https://ay-telemetry.driftops.cloud/v1/install`), over `https://` only, in the background, with a 3 second limit and no retry.
- The receiver is self-hosted by the author, in a separate repository. It answers 204 when the event is accepted and 400, 413 or 415 for a body that breaks the contract. For each event it stores the arrival time (UTC, milliseconds), the IP address of the request, the country, region, city, ASN and network name looked up from it in a local DB-IP Lite database, and the validated body as JSON. No headers, no user agent, no expiry: it is kept indefinitely. The router in front of it keeps its usual connection log (client IP, 31 days). The IP address is not part of the body.
- The receiver validates with a vendored copy of `src/schema.ts`: a field added here is refused with a 400 until that copy is updated.
- IP Geolocation by [DB-IP](https://db-ip.com) (CC BY 4.0).

An empty `telemetry.url` makes the installer send nothing. Changing the URL means editing `manifest.txt` and running `bun .github/scripts/manifest.ts sync`.

## Fields

Required, always present:

| Field | Type and rule | Example |
| --- | --- | --- |
| `installer` | `X.Y.Z` or `dev` | `"0.4.0"` |
| `command` | `install`, `upgrade`, `uninstall`, `doctor` | `"upgrade"` |
| `components` | object, key one of `gateway bulkhead logbook ay aybar`, value `X.Y.Z` or `other` | `{"gateway":"0.2.1"}` |
| `macos` | `X`, `X.Y` or `X.Y.Z`, or `other` | `"15.2"` |
| `arch` | `aarch64`, `amd64`, `other` | `"aarch64"` |
| `result` | `ok`, `failed` | `"ok"` |
| `failed_step` | empty when `ok`, else one name from `STEPS` | `"fetch-gateway"` |
| `duration` | `0-10s 10-30s 30-60s 1-2m 2-5m 5-10m 10m+` | `"30-60s"` |
| `selected_components` | list of distinct component names | `["gateway","bulkhead"]` |
| `aybar` | boolean | `false` |
| `sudo_used` | boolean, a step of the run used `sudo` | `false` |
| `source` | `release` or `checkout` | `"release"` |
| `flags` | list of distinct option names from `FLAGS`, never a value | `["yes","port"]` |

Optional, left out when the installer cannot read them:

| Field | Type and rule | Example |
| --- | --- | --- |
| `install_id` | UUID v4, lowercase, from `~/.config/ay/install-id`; random, never derived from the machine or the user | `"3f9c2a64-7d1e-4b58-9a0c-5e2d8f6b1a73"` |
| `mac_model` | `sysctl hw.model`, letters, digits, one comma | `"Mac16,1"` |
| `cpu` | `sysctl machdep.cpu.brand_string`, 1 to 64 of letters, digits, space and `().@+-` | `"Apple M4 Pro"` |
| `ram_gb` | integer, 1 to 4096 | `24` |
| `disk_free` | free space of the home volume: `<20G 20-50G 50-100G 100-250G 250G+` | `"100-250G"` |
| `locale` | `ll`, `ll_CC` or `ll-Script_CC` | `"fr_FR"` |
| `timezone` | IANA name, up to three segments | `"Europe/Paris"` |
| `logins` | doctor and upgrade only: object, key one of `claude codex copilot gemini antigravity other`, value integer 1 to 9999 | `{"claude":2,"codex":1}` |
| `plugins_enabled` | doctor and upgrade only: list of distinct ids from `account-scope`, `archive` | `["account-scope"]` |

`logins` and `plugins_enabled` come from the local gateway's management API (`/v0/management/auth-files` and `/v0/management/plugins`) with the key in `~/.config/ay/main.management-key`. They are counts and fixed names only: no account name, email, file name or key is read into the body. With no key file, or a gateway that does not answer within 2 seconds, they are omitted.

Example body:

```json
{"installer":"0.4.0","command":"upgrade","components":{"gateway":"0.2.1","bulkhead":"0.1.1"},"macos":"15.2","arch":"aarch64","result":"ok","failed_step":"","duration":"30-60s","selected_components":["gateway","bulkhead"],"aybar":false,"sudo_used":false,"source":"release","flags":["yes"],"install_id":"3f9c2a64-7d1e-4b58-9a0c-5e2d8f6b1a73","mac_model":"Mac16,1","cpu":"Apple M4 Pro","ram_gb":24,"disk_free":"100-250G","locale":"fr_FR","timezone":"Europe/Paris","logins":{"claude":2,"codex":1},"plugins_enabled":["account-scope"]}
```

## Error reports

`POST /v1/errors` on the same host, `application/json`, at most 16 KiB. `src/errors.ts` is the contract (`validateErrors()`, `validateErrorsBody()`), tested by `errors.test.ts`. It has no imports: the receiver vendors it next to `schema.ts`.

| Field | Type and rule | Example |
| --- | --- | --- |
| `schema` | `1` | `1` |
| `install_id` | optional, UUID v4, lowercase, the same ID as in the install event | `"3f9c2a64-7d1e-4b58-9a0c-5e2d8f6b1a73"` |
| `source` | `ay`, `installer` | `"ay"` |
| `versions` | object, key one of `ay gateway bulkhead ay-bar claude installer`, value `X.Y.Z`; may be empty | `{"ay":"0.11.0"}` |
| `macos` | `X`, `X.Y` or `X.Y.Z` | `"26.6"` |
| `arch` | `arm64`, `amd64` | `"arm64"` |
| `events` | list of 1 to 20 errors | |

Each error, every field required:

| Field | Type and rule | Example |
| --- | --- | --- |
| `component` | `ay`, `gateway`, `bulkhead`, `installer`, `claude-code` | `"gateway"` |
| `code` | 1 to 40 of `a-z 0-9 _` | `"upstream_401"` |
| `message` | at most 300 characters | `"claude answered 401"` |
| `count` | integer, 1 to 100000 | `3` |
| `first`, `last` | RFC 3339 in UTC, ending in `Z` | `"2026-12-23T09:00:00Z"` |

The answer is 204, or 400, 413, 415 or 429 with an empty body. An unknown field at any level is refused.

The sender cleans each message. Before it stores one, the receiver cleans it again with `clean()`: emails, tokens and long secrets, URL logins and query strings, paths in home, temp and volume folders, IP addresses other than loopback, `*.ghe.com` tenants and `*.local` host names are replaced by a placeholder such as `<email>`. This works on patterns, so it is a safety net and no guarantee: a sender must not rely on it.

Each error is stored as one row with the arrival time, the IP address and the location looked up from it, the same as an install event and with no expiry. Errors have their own limits, so many of them don't push out install events: 20 reports a minute from everybody together, and 200,000 stored errors. Past either the answer is 429 and nothing is stored. `clean()` runs on input anybody can post, so its patterns must stay linear; a test holds a full report of hostile messages under 50 ms.

```json
{"schema":1,"install_id":"3f9c2a64-7d1e-4b58-9a0c-5e2d8f6b1a73","source":"ay","versions":{"ay":"0.11.0","gateway":"0.2.1"},"macos":"26.6","arch":"arm64","events":[{"component":"gateway","code":"upstream_401","message":"claude answered 401","count":3,"first":"2026-12-23T09:00:00Z","last":"2026-12-23T09:05:10Z"}]}
```
