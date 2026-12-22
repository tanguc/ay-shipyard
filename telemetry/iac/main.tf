# ay-shipyard install telemetry Worker. worker.mjs is built from ../src with
# `bun run telemetry:build` and copied next to this file before a plan

resource "cloudflare_workers_script" "telemetry" {
  account_id         = var.account_id
  script_name        = var.script_name
  content            = file("${path.module}/worker.mjs")
  main_module        = "worker.mjs"
  compatibility_date = "2026-12-01"

  bindings = [
    {
      # Analytics Engine creates the dataset on the first write
      name    = "EVENTS"
      type    = "analytics_engine"
      dataset = var.dataset
    },
    {
      name         = "LIMITER"
      type         = "ratelimit"
      namespace_id = var.ratelimit_namespace_id
      simple = {
        limit  = var.ratelimit_per_minute
        period = 60
      }
    },
  ]

  # no Workers Logs: invocation logs would keep request metadata, client IP included
  observability = {
    enabled = false
    logs = {
      enabled         = false
      invocation_logs = false
    }
  }
}

resource "cloudflare_workers_script_subdomain" "telemetry" {
  account_id       = var.account_id
  script_name      = cloudflare_workers_script.telemetry.script_name
  enabled          = var.workers_dev
  previews_enabled = false
}

resource "cloudflare_workers_custom_domain" "telemetry" {
  count = var.hostname == "" ? 0 : 1

  account_id = var.account_id
  zone_id    = var.zone_id
  hostname   = var.hostname
  service    = cloudflare_workers_script.telemetry.script_name
}
