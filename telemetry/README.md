# Install telemetry contract

`install.sh` sends one anonymous event at the end of an `install`, `uninstall` or `doctor` run. The main README (Telemetry) says what is sent and how to turn it off. This folder holds the payload contract the installer tests check against.

- `src/schema.ts` defines the only accepted payload: every field present, no other field, every value from a fixed list or a plain `X.Y.Z` version, at most 1 KiB. `schema.test.ts` tests it, and `tests/telemetry.test.ts` validates what real installer runs send against it.
- The event is a `POST` of `application/json` to the `telemetry.url` in `manifest.txt` (`https://ay-telemetry.driftops.cloud/v1/install`), over `https://` only, in the background, with a 3 second limit and no retry.
- The receiver is self-hosted and run by the AyStack maintainer. It answers 204 when the event is accepted and 400, 413 or 415 for a body that breaks the contract. It stores no IP addresses or request headers.

An empty `telemetry.url` makes the installer send nothing. Changing the URL means editing `manifest.txt` and running `bun .github/scripts/manifest.ts sync`.
