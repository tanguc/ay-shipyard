variable "account_id" {
  type = string
}

variable "script_name" {
  type    = string
  default = "ay-shipyard-telemetry"
}

variable "dataset" {
  type    = string
  default = "ay_shipyard_installs"
}

variable "ratelimit_namespace_id" {
  type        = string
  description = "positive integer, unique among the account's rate limit namespaces"
  default     = "4101"
}

variable "ratelimit_per_minute" {
  type        = number
  description = "events accepted per minute per Cloudflare location, all clients together"
  default     = 60
}

variable "workers_dev" {
  type        = bool
  description = "serve on <script>.<account subdomain>.workers.dev"
  default     = false
}

variable "hostname" {
  type        = string
  description = "custom hostname on a zone of the account; empty for none"
  default     = ""
}

variable "zone_id" {
  type    = string
  default = ""
}
