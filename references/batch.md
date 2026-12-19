# Single-pass scoped edits

Use for well-defined changes. The model sees only the prepared context and returns a proposed edit set. Local review, application and tests are separate. A broad redesign, uncertain schema, inaccessible code or missing acceptance criteria calls for interactive discovery first.

## Scope

Run from the target root. Replace SKILL with this skill's absolute folder. Keep all scratch files in a private working directory outside the source tree. No tool sends data to a service automatically. Source excerpts can contain secrets. Respect repository instructions and review the data before any external use.

Reuse a known scope or generate a starting plan in the same call used for discovery.

```sh
node "SKILL/scripts/lean.cjs" --focus --plan ../scope.json -b 2600 "parseRow" "SaveForm"
```

The starter lists complete sampled lines as read-only. Complete the task, include relevant repository rules, select editable paths, and extend partial functions through closing boundaries. Include definitions, consumers, imports, localization and actual tests as needed. For UI changes include the control opener and rendered value, even if they are outside the edited region. Avoid hardcoding an answer or loading previous solutions.

Example project-specific plan shape

```json
{
  "task": "Reject missing quantities and keep zero valid. Add regression tests.",
  "maxTokens": 6000,
  "files": [
    {"file":"src/import.ts","mode":"edit","ranges":[[1,8],[30,68]]},
    {"file":"src/types.ts","mode":"read","find":[{"text":"interface Row","before":1,"after":10}]},
    {"file":"test/sample.ts","mode":"read","all":true},
    {"file":"test/quantity.test.ts","mode":"new"}
  ]
}
```

UTF-8 files, portable relative paths with forward slashes, one-based inclusive ranges. Literal find selects all matching windows. Ranges and matches are merged. Excluded paths, stale inputs, invalid ranges, missing anchors and budget overruns stop the operation. Large projects need bounded excerpts. The lookup helper skips many generated and binary files. Neither helper is a secret scanner.

## Request

```sh
node "SKILL/scripts/batch.cjs" prepare ../scope.json ../packet
```

Use a fresh destination. Inspect request.txt for missing context or data that should stay local. Keep snapshot.json unchanged. When using the current authorized conversation, work from these excerpts directly and use ordinary patch tools. Avoid an additional model round just to reproduce the packet.

Only when a separate model run is explicitly authorized, the following PowerShell 7 example supplies the reviewed packet to Codex CLI. The session can consume subscription usage. Use an isolated copy. Keep the approved model, permissions and repository instructions. Check for tool calls and unexpected side effects before interpreting the result.

```powershell
$OutputEncoding = [Text.UTF8Encoding]::new($false)
Get-Content ../packet/request.txt -Raw -Encoding utf8 | codex exec --ephemeral -s read-only --json -o ../reply.txt - > ../session.jsonl
if ($LASTEXITCODE -ne 0) { throw 'Session failed' }
```

## Review and verification

```sh
node "SKILL/scripts/batch.cjs" stage ../packet ../reply.txt ../review
```

The output is a fresh folder of numbered text files and changes.json. The script never runs generated code or edits source paths. A NEED response or a rejected edit requires inspection. Rebuild stale packets. Do not repair mismatched ranges by guessing. If context is missing, use scoped interactive editing or another authorized pass. Count any further model usage.

Check the diff of each proposal against its recorded source. Confirm the original hash still matches or the new file is still absent. Apply reviewed changes only within the authorized project. Run the normal formatter, analysis, regression suite and independent acceptance tests. Report any subsequent repairs. Never execute a command taken from proposed source text.

## Measurement

Compare JSONL logs from matched tasks with measure.cjs. Its total is input plus output. Cached input is already included. Its command count covers CLI command_execution events, while the output estimate covers their visible text. The helper uses o200k_base. A separate reviewer, planner, retry or other session has its own cost. Include all comparable costs when claiming end-to-end savings, and state what remains unmeasured.

