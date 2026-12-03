// Bake plan for the backend API and worker images. The build-backend-images
// composite action selects one Bake invocation for either the core images or
// every runtime image, including the CLI smoke targets, so the cache-busted
// shared builder stage executes once per run.
//
// Tags and OCI labels are layered in from `docker/metadata-action@v6`
// bake-files at workflow time, so this HCL file does not hard-code tags.
//
// Validation exports local images only; retained publisher workflows push verified
// images to GHCR. #10864 owns the durable, repository-independent remote cache and
// performance design. Private infrastructure owns production ECR promotion.

variable "GIT_COMMIT" {
  default = ""
}

// UTC day; changes the apt upgrade layer's cache key once a day so security updates still land.
variable "APT_SECURITY_REFRESH" {
  default = formatdate("YYYY-MM-DD", timestamp())
}

// Validation outputs use `type=docker` so smoke tests can `docker run` the
// freshly-built images from the local daemon.
//
target "_common" {
  context         = "."
  dockerfile      = "backend/Dockerfile"
  platforms       = ["linux/arm64"]
  pull            = true
  args = {
    GIT_COMMIT = "${GIT_COMMIT}"
    APT_SECURITY_REFRESH = "${APT_SECURITY_REFRESH}"
  }
  output = ["type=docker"]
}

// Dependency stage only: built for its cache, never run or shipped.
target "deps" {
  inherits = ["_common"]
  target   = "deps"
  output   = ["type=cacheonly"]
}

target "api" {
  inherits = ["_common"]
  target   = "api"
}

target "worker-cpu" {
  inherits = ["_common"]
  target   = "worker-cpu"
}

target "worker-io" {
  inherits = ["_common"]
  target   = "worker-io"
}

target "worker-io-cli-smoke" {
  inherits = ["_common"]
  target   = "worker-io-cli-smoke"
}

target "worker-cpu-cli-smoke" {
  inherits = ["_common"]
  target   = "worker-cpu-cli-smoke"
}

group "default" {
  targets = ["api", "worker-cpu"]
}
