# Code execution research closeout

The 01–03E programme is closed. Ordinary browser tools remain the supported execution path. No new research campaign, release, publication or deployment is part of this cleanup.

## Release baseline and preservation

This review branch starts at CLI main `7f4c5b17eaff8cc5d2e48eeeca9ccc11085bbbed` (2.5.2). The remote default branch and commit were checked on 2026-12-30. The research working tree instead starts at `56c85931b0f08fd35ac6e47927d0fd7fdf761243`, with additional uncommitted files. Those trees are deliberately not overlaid.

Main never contained the hybrid runtime, observation/mission-state adapters, transfer/continuity tools, full-content request tracing or QuickJS dependency. Their removal from the release integration is therefore achieved by keeping them out, not manufacturing deletion patches against main. Existing browser permissions, click evidence/stabilization, mission anchors, human handoff, managed startup/attachment, redaction, recovery reports and JEV behavior remain in place.

Recoverable reference: `research-archives/code-execution-closeout-20261230/archive-reference.json` in the shared workspace. The archive contains 15,000 allowlisted files across both repositories, including tracked working source, untracked implementation/tests, dependency locks, documentation and ignored research evidence. SHA-256 of `archive.tar.gz`:

`478f0270e3c6d02c4fa5cb4f05189f5d4476535a82827f69ccafc9c7c523d8e3`

Extraction was checked against every captured file hash. Local sensitive configuration, authentication/runtime output, dependency installations and symlink targets are excluded. Frozen research plans, failures, raw evidence, source snapshots, analyzer versions and sealed manifests are preserved unchanged. Manifests that refer to research source paths are verified in the extracted sibling research trees; release-source divergence is intentional and separately documented. The bundle is local workspace storage; off-host replication has not been performed. Its inventory includes unrelated/shared source to make the sanitized working tree recoverable without discarding development work. No Git history or credentials are bundled.

## Compatibility rejection

`--execution-strategy=tools` (including the separate-value spelling), `execution.strategy: "tools"`, and `TESTRONAUT_EXECUTION_STRATEGY=tools` remain accepted compatibility no-ops. Batch/code/unknown/missing CLI values fail explicitly. Unsupported execution configuration also fails even if the environment requests tools. Remove old execution fields such as allowedOrigins, timeoutMs and action/output limits.

Exact retired environment keys are rejected when populated: TESTRONAUT_EXECUTION_ORIGINS, TESTRONAUT_EXPERIMENT_EVIDENCE_DIR, TESTRONAUT_CONTINUITY_DIR and TESTRONAUT_REQUEST_TRACE. COMPACT_FIRST and AGGREGATION experimental flags accept only unset/empty/0; TESTRONAUT_EXPERIMENT_EVIDENCE_CONTINUITY accepts only unset/empty/off. This includes retirement of bounded/no-stub/no-window/index/memory/reconcile modes. No broad environment-prefix matching is used; other experiment metadata and JEV settings remain independent. Checks run at CLI/config/runner/direct-agent boundaries before mission/browser startup.

## Shared behavior retained pending separate review

Release scope: npm 2.5.3 contains retirement compatibility handling, but not this telemetry patch. PR #199 merged into the retirement review branch rather than main. This follow-up integrates its preserved commit `fa767771e43231a1754bb8da8ce01473de907155` onto the 2.5.3 main baseline; it does not publish a new package or reopen research. The fields below describe this integration, not telemetry guaranteed in npm 2.5.3.

Additive step telemetry from the research working tree is preserved: modelRequests, inferenceMs, toolCalls, humanWaitMs, cachedInputTokens, reasoningTokens and cacheWriteInputTokens, including closure usage. OpenAI resolvedModel remains returned. Terra's existing function-tool reasoning setting stays unchanged. These are retention decisions, not endorsement of research efficacy.

Compatibility concerns remain open: absent cache-write usage is still assumed zero for non-Anthropic providers and unknown for Anthropic; cache/reasoning reads otherwise remain null when missing. modelRequests counts logical chat dispatches, not every SDK/native retry. Inference/tool/human timings are inclusive and can overlap. These fields are not authoritative invoice accounting. Full-content tracing is not reintroduced. Existing report statuses, verification semantics, human-assisted fields and redaction behavior are unchanged.

## Verification and review

Run production regressions with Node 22.22.3 and the committed main lockfile. Tests use mocks or local fixtures; no provider-backed research benchmark is authorized. Review package contents, production dependency closure, retired-setting rejection and retained browser/handoff/auth/report tests. The original research working trees and archive hashes must still match after preparation.

No package version or dependency lock changes are needed: main already excludes QuickJS. No merge, release workflow, npm publication or deployment is authorized. Prepare a normal review PR against main only after approval of the patch and preservation record. Keep 04 delegation and 05 routing deferred.
