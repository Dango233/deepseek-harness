# Agent Note: Share one lifecycle engine across persistent shell dialects

Status: proposed

English | [中文](2026-08-25-share-persistent-shell-lifecycle-engine.zh.md)

## Problem

`@deepseek-ai/dsh-tool-bash-persistent` and `@deepseek-ai/dsh-tool-pwsh-persistent` deliberately mirror one another, but the mirror now duplicates the ownership-sensitive part rather than only shell syntax. Their production sources total 986 lines and repeat the owner-scoped shell registry, unpublished-creation tracking, plugin and owner cleanup, per-owner serialization, command deadline loop, scrollback pagination, partial-output recovery, reset paths, and tool registration; their two test suites add another 1,574 lines. The PowerShell implementation was correctly copied while its lifecycle shape was still being established, as recorded by the [persistent pwsh over the terminal seam decision](../../implemented/architecture/2026-08-11-pwsh-persistent-pty.md), but leaving both copies independent now makes every lifecycle fix require two matching edits and two matching fault matrices.

The duplication is observable in production rather than test scaffolding. The CLI minimal preset mounts `tool-bash-persistent` on POSIX and `tool-pwsh-persistent` on Windows, the package catalog publishes both model-facing tools, and the JSON-RPC example mounts the persistent bash leaf. The terminal backend beneath them already expresses bash and pwsh as two dialects of one owner-scoped PTY provider. The earlier [pwsh tool bash parity decision](../../implemented/feature/2026-08-02-pwsh-tool-bash-parity.md) explicitly deferred a shared base until a persistent-PTY twin made its shape observable; that condition now exists.

## Proposal

Introduce one neutral persistent-shell lifecycle engine under `packages/shell/` and reduce the existing bash and pwsh packages to thin public leaves. The leaves retain their current package names, Loader contracts, model-facing tool names, descriptions, parameter text, platform composition rows, and dialect-specific tests. Each leaf supplies a closed dialect policy to the engine; the policy owns marker syntax, command quoting and wrapping, initialization input, completion extraction, partial-output cleanup, prompt or stdin-read readiness, reset and status wording, and the dialect-specific timeout code. The engine owns only the behavior that is already call-for-call identical.

The shared engine owns tool registration, per-owner serialization, retained-scrollback pagination, output clipping, the command polling loop, and the owner-scoped session cache. It must remain an internal implementation dependency of the two leaves rather than a third model-facing tool. Neither the tool schema nor the CLI composition gains a dialect selector, and the terminal service remains the authoritative owner of published sessions and backend cleanup.

### Ownership and lifecycle invariants

The engine must preserve each current sentinel as a distinct transition owner. `pending: WeakMap<Agent, Promise<TerminalSessionId>>` coalesces concurrent requests for the same unpublished owner session; `creating: Set<Promise<TerminalSessionId>>` lets plugin teardown await creations that are not yet present in `live`; `live: Map<Agent, TerminalSessionId>` caches only successfully published terminal identities; `ownerCleanupInstalled: WeakSet<Agent>` prevents duplicate owner effects; and the lifecycle `AbortController` cancels allocation when the plugin scope disposes. The per-owner promise queue continues to serialize commands without converting a failed command into a failed queue tail.

The terminal registry, not the shared engine, remains the resource authority. The production allocation chain is `bash|pwsh tool leaf -> serialized(owner) -> persistentShells.get() -> TerminalSessionService.spawn() -> terminal-bash dialect backend -> subprocess-local terminal handle`. The engine may cache a session id only after `spawn()` publishes it. Unpublished backend rollback, duplicate-name reservations, close de-duplication, and process-tree quiescence remain in `TerminalSessionService` and its backend. An owner effect in the tool drops only its cache entries because the terminal registry's exact-owner effect owns closing the session; plugin disposal instead aborts the lifecycle, awaits every `creating` promise, awaits closing every `live` session, and only then clears the cache.

Reset remains an awaited ownership transfer, not a map deletion presented as cleanup. Initialization failure, send failure, timeout, abort, and observed shell exit remove the cached identity and await `ctx.terminals.kill()` when the registry still owns that identity. A terminal close failure must continue to reject while the registry retains its retryable closing record; the engine must not swallow that failure or claim quiescence. The existing `TerminalBackendCleanupError` and unpublished-spawn cleanup protocol remain unchanged.

The command loop must preserve its current first-terminal arbitration order. It re-observes an already-exited session before sending; after one send settles it reads the incremental and retained output, distinguishes the engine-owned timeout from upstream abort, accepts a valid nonce-and-status completion marker before treating the same settled send as a session exit, then applies the dialect readiness rule (`stdin_read` for bash or controlled prompt completion for pwsh). Timeout and abort reset the shell before returning or throwing, and shell exit renders captured output before the reset notice. A dialect policy may implement those syntax and readiness differences, but it may not reorder timeout, abort, marker completion, session exit, or readiness.

### Production consumers and compatibility boundary

The direct production consumers that must remain source-compatible are the platform-gated rows in `apps/cli/config/agent-presets/minimal/agent.cordis.yml`, the workspace dependencies in `apps/cli/package.json` and `examples/package.json`, the `tool-bash-persistent` row in `examples/jsonrpc-agent/minimal.cordis.yml`, and both entries in `scripts/gen-tool-catalog.ts`. Generated catalogs and keyless snapshots are compatibility evidence, not a reason to keep duplicate implementations. Tests and package READMEs are not production callers, but they must be updated to describe the shared engine without weakening the two public package contracts.

No public package is removed by this proposal. `@deepseek-ai/dsh-tool-bash-persistent` continues to register `bash`; `@deepseek-ai/dsh-tool-pwsh-persistent` continues to register `pwsh`; their current `Config` fields and defaults remain member-identical; and exactly one leaf continues to mount on each supported platform. The neutral engine exports no additional model tool and is not mounted directly in a composition.

### Expected deletion

The measured starting surface is 986 production lines in the two `src/index.ts` files plus 1,574 lines in their loader-composition and tool tests. After paying for the neutral engine, dialect policies, and thin leaves, the expected net deletion is 300–450 production lines and 700–1,100 total lines. The implementation does not qualify as this simplification if it deletes fewer than 250 production lines or 500 total lines after manifests, tests, and documentation are counted; in that case the new ownership layer costs more than the duplication it replaces and this proposal should be rejected or narrowed.

## Alternatives considered

**Keep the deliberate mirrors.** Copying the bash implementation was the shortest safe route while persistent PowerShell semantics, ConPTY readiness, wrapper echo, and reset behavior were new. It no longer isolates dialect risk: the repeated owner registry, teardown, queue, deadline, pagination, and status loop are dialect-independent, and a bug fix in any of them can now drift across two shipped platform paths.

**Replace both leaves with one model-facing tool and a public dialect config.** This would delete more package surface, but the model-visible contract is the shell dialect: tool name, path syntax, environment syntax, quoting advice, prompt behavior, and platform facts differ. Retaining two thin leaves preserves honest schemas and current package/composition compatibility while still deleting the duplicated lifecycle.

**Extract only marker, clipping, or queue helpers.** Small helpers would reduce a few lines but leave the stateful ownership and teardown copies—the expensive part to review and the part most likely to drift. The repeated call sites are now sufficient to define one lifecycle engine without speculative hooks.

**Move command execution into `TerminalSessionService`.** The terminal registry owns generic session publication, owner authorization, active-send exclusion, rollback, and quiescent close. Shell marker protocols, model-facing clipping, reset messages, and command completion are consumer policy; moving them into the registry would couple a platform-neutral capability seam to two model tool dialects and would not simplify other terminal consumers.

## Acceptance criteria

- The bash and pwsh public packages, tool names, schemas, Config fields/defaults, catalog entries, and platform-gated CLI rows remain compatible, with exactly one persistent shell leaf mounted per host.
- One neutral engine is the only production owner of `pending`, `creating`, `live`, owner cleanup installation, lifecycle abort, the per-owner serialization queue, scrollback pagination, clipping, and the shared command arbitration loop; exact-symbol searches find no second implementation of those mechanisms in either leaf.
- The dialect policies contain only observable shell differences: wrapper and quoting syntax, marker extraction, initialization, prompt or stdin-read readiness, echo/prompt cleanup, timeout code, and model-visible wording.
- Fault-injection tests prove concurrent creation coalescing, serialization after success and failure, owner disposal, plugin disposal during unpublished creation, initialization rollback, send failure, close failure propagation, timeout reset, upstream abort reset, shell-exit reset, marker-versus-exit arbitration, and no orphaned live or unpublished session.
- The shared keyless matrix proves bounded output, lost-prefix reporting, pagination, non-zero exit rendering, clean success, and per-owner isolation once; dialect suites retain only their syntax/readiness cases.
- Real POSIX bash tests prove cwd and environment persistence, multiline and quoted commands, `stty -echo` initialization, native exit status, timeout/abort, `exit` reset, large-output clipping, and return from an interactive or stdin-reading child.
- Real Windows ConPTY pwsh tests prove prompt bootstrap, PSReadLine wrapper-echo removal, `$LASTEXITCODE`, terminating PowerShell errors, multiline and here-string input, cwd and environment persistence, timeout/abort, `exit` reset, and large-output clipping.
- Loader composition, keyless tool snapshots, typecheck, coverage, doc-sync, module-graph verification, build, and hygiene pass, and the final diff meets the minimum net-deletion threshold.

## Risks

The main risk is turning visible dialect differences into generic callbacks whose ordering is no longer reviewable. The policy must stay closed and data-oriented where possible, and the common engine must retain the current arbitration and cleanup sequence rather than offering reorderable lifecycle hooks. A second risk is false confidence from a shared fake-terminal suite: POSIX bash and Windows ConPTY must retain real-shell evidence because echo, prompt control, signal behavior, and readiness differ. The neutral package adds one ownership boundary and dependency edge; the net-deletion threshold prevents that boundary from surviving if it merely relocates the same volume of code. This proposal deliberately gives up independent evolution of the duplicated lifecycle, while retaining independent dialect syntax and model contracts.
