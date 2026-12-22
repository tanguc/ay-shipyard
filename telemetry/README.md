# Install telemetry endpoint

A Cloudflare Worker that takes the anonymous event `install.sh` sends at the end of a run (the payload is in the main README, Telemetry) and writes it to Workers Analytics Engine.

- `POST /v1/install` with `Content-Type: application/json`, at most 1 KiB. The body must match `src/schema.ts` exactly: every field present, no other field, every value from a fixed list or a plain `X.Y.Z` version. Anything else is refused with 400 (bad body), 413 (too big) or 415 (not JSON).
- Any other method on that path answers 405, any other path 404. There are no public stats.
- 204 with an empty body when the event is stored, 429 when the rate limit is spent, 503 when the dataset binding is missing.
- The Worker reads the body and two headers (`Content-Type`, `Content-Length`) and nothing else: no client IP, no other header, no `request.cf`. Nothing is logged, and Workers Logs stay off in the IaC because invocation logs would record request metadata.

## Storage: Workers Analytics Engine

Analytics Engine is on the Workers Free plan (100,000 data points written and 10,000 SQL queries a day, not billed at the time of writing), needs no resource of its own (the dataset is created on the first write) and is built for counting rows by dimension. It keeps data for three months, which is enough for install stats. D1 is free too but would need a database, a table and a migration in the IaC, and keeps rows forever, which this data doesn't need.

One event is one data point, `doubles = [1]`, `indexes = [command]`, and the blobs in this order:

| Blob | Field |
| --- | --- |
| `blob1` | installer |
| `blob2` | command |
| `blob3` | result |
| `blob4` | failed_step |
| `blob5` | duration |
| `blob6` | macos |
| `blob7` | arch |
| `blob8` | components, comma-separated in install order |
| `blob9` to `blob13` | version of gateway, bulkhead, logbook, ay, aybar (empty when absent) |

Example query (SQL API):

```sql
SELECT blob2 AS command, blob3 AS result, blob4 AS step, SUM(_sample_interval) AS runs
FROM ay_shipyard_installs
WHERE timestamp > NOW() - INTERVAL '30' DAY
GROUP BY command, result, step
ORDER BY runs DESC
```

## Rate limit

The Workers rate limiting binding, with one constant key: 60 events a minute per Cloudflare location, all clients together. No per-client key, so the limiter never sees an address. Install traffic is far below that; the limit only caps how fast someone could fill the dataset.

## Build and test

```sh
bun test telemetry/          # Worker and schema, in-process with fake bindings
bun run telemetry:build      # telemetry/dist/worker.mjs, the module the IaC uploads
```

## Deploy

Cloudflare resources go through the owner's OpenTofu/Terragrunt repository, never wrangler or the dashboard. `iac/` holds the module to copy there (`cloudflare/ay-shipyard-telemetry/`): the Worker script with its Analytics Engine and rate limit bindings, the `workers.dev` switch and an optional custom domain. `iac/terragrunt.hcl.example` shows the inputs. Once applied, put the endpoint URL (ending in `/v1/install`) in `telemetry.url` of `manifest.txt` and run `bun .github/scripts/manifest.ts sync`.

The production endpoint is `https://ay-telemetry.driftops.cloud/v1/install`, already set in `manifest.txt`: apply the module with `hostname = "ay-telemetry.driftops.cloud"` and the `zone_id` of `driftops.cloud` (a Workers custom domain, so Cloudflare issues the certificate and creates the DNS record). Until it is applied, the installer's background POST fails quietly and the run is unaffected.

Rules that stay in force: the URL must be `https://` (the installer ignores any other scheme and the tests refuse plain http), the Worker stays free of logging and of any use of the client address, and the endpoint is the only host the installer ever posts to. Check a deployment with one valid event (`curl -sS -o /dev/null -w '%{http_code}\n' -H 'Content-Type: application/json' --data '<example from the README>' https://ay-telemetry.driftops.cloud/v1/install`, expect 204) and one body with an extra field (expect 400). That sends a test event into the dataset; run it once, before announcing the release.
