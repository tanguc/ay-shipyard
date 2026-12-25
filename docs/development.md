# Development

`install.sh` is the whole installer. `manifest.txt` pins each component's version and SHA-256 checksums, and a copy of it is embedded in the script. Each component keeps its own repository and releases. The script runs with the `/bin/bash` 3.2 that ships with macOS and is one brace group, which bash reads to the end before running anything: a download cut short is a syntax error and changes nothing.

Inside the manifest, the state file and the statistics, ay-bar has its old name `aybar`.

## Releases and automation

`.github/workflows/`:

- **release-on-push**: every push to `main` runs the lint job (`bash -n`, shellcheck, the cascade tests) on Linux. When the commits since the last `v*` tag call for a release (`.github/scripts/next-version.sh`: `fix`/`perf` patch, `feat` minor, breaking minor while below 1.0; `docs`, `test`, `chore`, `ci` and the like cut nothing), the full installer suite runs on macOS, the annotated tag is pushed and the `release` workflow publishes `install.sh` (with the tag stamped into `SHIPYARD_VERSION`), `manifest.txt` and `checksums.txt`.
- **manifest-cascade**: every 20 minutes and on demand. With nothing new it stops after one short job on `ubuntu-latest`. `bun .github/scripts/manifest.ts cascade --write` reads each component's latest release and its `checksums.txt` (and `compat.txt` for plugins), rewrites `manifest.txt` and the copy embedded in `install.sh`, the tests run on the result, and the job commits `fix(manifest): ...` to `main` and releases in the same run. The gateway only moves once every plugin with a release is built for the new gateway; until then the manifest keeps the current gateway and takes only plugin releases built for it. When a release no longer has the file named by `<component>.asset` but has the one named by `<component>.asset_next`, the manifest takes the new name.

  `<component>.max_version` is the newest `MAJOR.MINOR` this installer was tested with. The cascade takes every patch release up to it and leaves out anything newer with a warning, because the suite installs stand-ins and can't tell that a real new version needs a newer installer. When a component releases a new minor version, check that `install.sh` can install it and raise the value in the same commit as any change it needs.

  `<component>.min_gateway` is the oldest gateway a component works with, from version `<component>.min_gateway_since` on (every version when that key is missing). The cascade keeps such a release back while the manifest's gateway is older, and the installer doesn't put it next to an older one.

The macOS suite takes about 3 minutes plus setup and runs only for pushes that cut a release and for cascade runs that changed the manifest; everything else runs on `ubuntu-latest`. The suite can't move to Linux: it runs `/bin/bash` 3.2 and needs `plutil`, `ditto`, `xattr`, `zipinfo`, `script` and Mach-O fixtures.

`bun .github/scripts/manifest.ts sync` copies `manifest.txt` into `install.sh` after a hand edit.

## Tests

```sh
bun test                                   # stubbed suite, about 4 minutes
AY_SHIPYARD_E2E=1 bun test tests/e2e.test.ts
AY_SHIPYARD_DENYLIST=~/.config/ay-shipyard/denylist bun test tests/lint.test.ts   # extra private patterns, one per line
```

The suite is TypeScript under `bun test`. Every test runs `install.sh` with `/bin/bash` (3.2) as a subprocess, with `HOME` set to a fresh directory under `/tmp` and a PATH that starts with `tests/stubs/`. The stubs replace `claude`, `launchctl`, `sudo`, `lsof`, `codesign`, `ps`, `open`, `go`, `tuist`, `xcodebuild`, `xcode-select`, `diskutil`, and on demand `id`, `uname`, `sw_vers`, `sysctl` and `df`; `curl` (which refuses `https://`) and `xattr` pass through to the real tools and log their calls, and the `curl` stub keeps any config it reads on stdin so tests can check the headers that never reach the command line. Every stub logs its arguments, and tests assert on that log: sudo never called, bootstrap after the plist exists, bootout before a plist is replaced. The `launchctl` stub keeps loaded jobs in the test's own directory and starts their programs, so a fake gateway (`tests/fake-gateway`, a small Go server built once into `tests/.cache`) really answers `/v1/models`. The login tests put a fake `ay` (`tests/fake-ay.sh`) in `~/.local/bin`, which logs its arguments and never signs in to anything. Release fixtures are real tarballs and zips for every component, with `checksums.txt` and `compat.txt`, served over `file://`. The sudo, uninstall, rc file and sign-in prompts are answered on a pseudo terminal (`expect`). Many tests compare a snapshot of the whole temp HOME before and after.

Nothing in the suite touches the real HOME, real launchd, real sudo, `/Applications` (`AY_SHIPYARD_APPLICATIONS_DIR` points at a temp directory) or the ports 8317, 8319 and 8320.

The end-to-end test is opt-in. It builds the real ay-gateway, ay-bulkhead and ay from checkouts next to this repository (or `AY_SHIPYARD_SRC_DIR`) with Go offline from the module cache, installs them into a temp HOME with `--no-service`, starts the gateway itself under `sandbox-exec` with outbound traffic limited to localhost, checks `/v1/models`, runs the real `ay list` on the starter config, stops the gateway, and checks that `uninstall --purge` leaves the temp HOME exactly as it was.

Lint:

```sh
bash -n install.sh && shellcheck -s bash install.sh
```

The lint tests also check that the manifest embedded in `install.sh` matches `manifest.txt`, so edit both together.
