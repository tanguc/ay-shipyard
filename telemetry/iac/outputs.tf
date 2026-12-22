output "script_name" {
  value = cloudflare_workers_script.telemetry.script_name
}

output "custom_domain" {
  value = try(cloudflare_workers_custom_domain.telemetry[0].hostname, null)
}
