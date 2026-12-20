# Mobile runtime

RepoCausal supports mobile incident intake, stack parsing, artifact quarantine and provider handoff. Real device execution still depends on an authorized device-cloud account.

## Stack parsing

`src/lib/mobile/symbolicate.ts` parses:

- JavaScript and React Native `at function (file:line:column)` frames,
- Android Java/Kotlin `at class.method(File.kt:line)` frames,
- iOS native frames with module, address, function and optional source location,
- Flutter `#N function (file.dart:line:column)` frames.

Frames are matched against repository paths by exact path, suffix, or a unique basename. A class-name hint can point at a likely Swift, Kotlin, Java, TypeScript or Dart file, but it is not marked resolved without a line.

## Debug artifacts

Symbolication requirements are explicit rather than guessed:

| Platform | Required artifact |
| --- | --- |
| Android | ProGuard/R8 `mapping.txt` |
| iOS | Matching dSYM and app binary |
| React Native / Hermes | Exact Metro/Hermes source map |
| Flutter | `--split-debug-info` symbols |

Android ProGuard class and method mappings are applied today. Hermes source maps are decoded locally and resolved before repository path matching. Native iOS symbolication uses `atos` through a validated argv runner when a binary, architecture and load address are supplied. The CLI exposes it as `repocausal mobile apple-symbolicate`. Flutter stack symbolication runs through `flutter symbolize` when the matching split-debug symbols file is supplied.

## Artifact quarantine

`src/lib/mobile/artifact-quarantine.ts` stores device logs, reports and build artifacts under a private content-addressed directory.

- Files are written with mode `0600`.
- Metadata records the SHA-256 digest, source, detected kind and media type.
- Existing identical artifacts are idempotent.
- Artifacts are never marked executable.
- Oversized files are rejected before writing.
- Text-like artifacts can be read back with a byte cap.

Set `REPOCAUSAL_QUARANTINE_DIR` and `REPOCAUSAL_MAX_ARTIFACT_BYTES` to change the location or limit.

## Providers

- **Revyl** can run a named test and, when `collectRunEvidence=true`, fetch device logs and the run summary, then quarantine them.
- **Expo/EAS** can run a documented workflow through the execution gateway.
- **Shipyard** and **E2E Testing Army** remain fail-closed placeholders without an adapter contract.
- **BrowserStack** has a Maestro adapter tested with fake HTTP. No authorized live BrowserStack run has been recorded.

All external providers require explicit consent and valid credentials. Tests use fake command runners and do not contact a device cloud.

## Crash upload endpoint

`POST /api/mobile/crashes` accepts an authenticated JSON crash, normalizes it into the incident inbox, quarantines the redacted signal and optional artifacts, and returns parsed frames plus required debug-symbol artifacts.

Authentication uses the shared webhook secret or a configured vendor signature. The raw vendor payload is not stored in the inbox; its hash remains on the incident. Quarantined artifacts are private and non-executable.

## Debug artifact registry

Authenticated clients can upload source maps, Hermes maps, ProGuard mappings, dSYM bundles and Flutter symbols to `POST /api/mobile/debug-artifacts`. Artifacts are quarantined with tenant, platform, release, build and kind labels. `GET` returns metadata only, filtered by those labels; artifact content is never returned by the registry.

Crash ingestion now retrieves matching stored text artifacts by tenant, platform and release. ProGuard mappings are applied to Android frames and Hermes/source maps to React Native frames before repository matching. Binary dSYM and Flutter artifacts are reported as available but are not executed by the route.

## Quarantine retention

Quarantined artifacts can be pruned by age through `repocausal mobile quarantine-prune --days <count>`. The default comes from `REPOCAUSAL_QUARANTINE_RETENTION_DAYS` or 30 days. Pruning removes the artifact directory and metadata atomically enough for local operation; it never touches the inbox or tenant archives.
