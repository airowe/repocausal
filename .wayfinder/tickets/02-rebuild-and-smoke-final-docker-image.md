---
title: Rebuild and smoke-test the production image at current HEAD
labels: [wayfinder:task, priority:release-blocker]
status: open
blocked_by: []
---

## Question

Can the current HEAD build the production Docker image and pass a read-only-root smoke test as UID/GID 1000 with health, readiness, workspace and viewer-login checks returning `200`?

The last Docker build verified an earlier tree. The latest probe could not connect to the Docker daemon. Record the exact daemon state, build command, image digest, image size, runtime command and HTTP results.

Evidence needed in the resolution:

- `docker build` exit status and image digest.
- Health, readiness, workspace and login status codes.
- Runtime UID/GID and read-only/tmpfs configuration.
- Server logs showing no startup errors.

## Evidence (2026-12-21)

- Docker daemon probe: `Cannot connect to the Docker daemon at unix:///Users/adamrowe/.docker/run/docker.sock. Is the docker daemon running?`
- A prior image build/run passed earlier in this session with read-only root and UID/GID 1000, but the latest source commit still needs a rebuild after the daemon is started.
- BLOCKED until Docker is running.
