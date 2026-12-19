# V4 workflow

The bundled tools use Node 18.18+ and prefer ripgrep. No API credentials, model requests or package installation are performed by the scripts. Use a fresh, private scratch location. Never check generated packets or diagnostic logs into a repository.

## Discovery

Run from the root with an existing UTF-8 task file and a new destination directory. Replace SKILL with the absolute installation path.

```sh
node "SKILL/scripts/flow.cjs" start ../task.txt ../packet --mode Batch --limit 8200
```

Omit --mode to route by task scope. Default approximate packet ceilings in o200k tokens are 1300 for Micro, 3400 for Focused, 8200 for Batch and 10800 for Deep. A ceiling protects input size. It does not impose a hard billing limit. Use --session N to compare a historical estimate with a session target and record whether actual logged totals fit. When no history is available, leave space for system instructions, output and follow-up. Stop on ambiguous scope or budget conflict and choose a narrower safe approach. Do not silently drop verification.

Use --paths src --paths test to narrow a large tree. Repeat --create path for intended new files. The planner also detects explicitly named new test paths in requests. Review the allowlist. It ranks local identifiers, paths, heuristic declarations, literal references, import basenames, translation keys and tests. Existing nearby tests and dependencies provide context. Some frameworks, dynamic calls, non-UTF8 files, arbitrary extensions, ambiguous words, ignored directories and generated assets require manual inspection. Mapping uses at most 3500 paths by default (--maxFiles N), 4 MiB per file and bounded scans. Lack of a partial flag is not proof of completeness. Use exact paths and the manual [packet format](batch.md) if discovery is insufficient.

The metadata store is independent per canonical project root and uses LEAN_V4_STORE or a user cache directory. It holds file paths, symbols, estimates of links, change stamps, task hashes and up to 40 outcomes. The helper also keeps compact seen-line ranges. No raw request, source body or raw diagnostic is put into this cache. Explicit packet and review files do contain code. Use --private and --no-store to avoid metadata persistence, and flow.cjs forget to clear helper and map records. Concurrent writes to the same cache can lose recent history. Run one task at a time per root.

Only recorded finish results feed adaptation. Repeated failures in a task family can broaden the next mode. Two successful small packets can lower its next default ceiling. Relevant categories such as layout or type errors add a reminder. This is local history, not training. Explicit limits and modes take precedence.

## Generation and review

Default to the current session. A separate proposal costs tokens and needs explicit authorization. For an authorized one-response run, inspect scope.json and request.txt for missing context, sensitive fields and applicable repository rules. The file filters are not a guarantee of privacy. On a clean isolated copy, use the PowerShell CLI example under [batch](batch.md), then run

```sh
node "SKILL/scripts/flow.cjs" stage ../packet ../reply.txt ../review
```

This checks the request, root, source snapshot, allowed ranges, overlap and incomplete replies. It creates inert numbered text files and changes.json. Check the diff, the original hashes and the permitted paths before applying reviewed changes. Never execute commands provided by generated text. Check the test suite, static analysis and project integrity using project-specific commands.

For failures, repair consumes a log file and selects a few affected locations in the original scope. If it only prints diagnostics, investigate using scoped reads. Repair packets must use fresh source snapshots. A repair does not automatically invoke a model. Include all retry logs in the final accounting. Do not reuse the original packet to overwrite a newer source file.

## Quality and costs

```sh
node "SKILL/scripts/flow.cjs" finish ../packet ../receipt.json ../report.json
```

Example receipt with project-specific paths, including an optional historical baseline

```json
{
  "sessions":["../attempt.jsonl","../repair.jsonl"],
  "baseline":"../baseline.jsonl",
  "checks":[
    {"name":"analysis","exit":0,"log":"../analysis.log"},
    {"name":"regression and acceptance","exit":0,"log":"../tests.log"}
  ],
  "scope":"State preparation, review and any excluded work."
}
```

Supply real exit codes and non-empty logs, with paths relative to the project root. finish validates their presence and hashes logs. It trusts supplied codes. Check that real assertions ran and the tests were not weakened. Failed checks yield status 1. Invalid receipts, incomplete turns and duplicate sessions are rejected. Use a new report file for each run. Include every completed model session, including planning, review and repairs, exactly once. Disclose unmeasured steps and interrupted requests. No session logs means no measured percentage. A CLI command count of zero in proposal mode excludes external local tools. Compare input plus output separately from input less cached input plus output. Do not add cached or reasoning tokens again. Summarize conclusions in the user's language.
