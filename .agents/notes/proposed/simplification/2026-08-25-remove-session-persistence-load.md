# Agent Note: Remove the SessionPersistence load compatibility API

Status: proposed

English | [中文](2026-08-25-remove-session-persistence-load.zh.md)

## Problem

`SessionPersistence` exposes four ways to materialize persisted events with overlapping shapes but different ownership: `prepare()` reserves the exact unpublished `Session` used by resume and commits cold recovery, `inspect()` borrows an immutable logical view without committing recovery, `readFrom()` reads a detached physical suffix, and `load()` commits recovery only to return another immutable logical view. The [Session preparation decision](../../implemented/architecture/2026-08-05-session-preparation.md) retained `load()` as a compatibility API and supplied a default `prepare()` that rebuilds a preparation from it.

No fixed production Consumer calls that compatibility operation. The only production references are the Service Definition's default `prepare()` fallback, `PersistenceCoordinator.load()`, and the forwarding methods on `JsonlSessionPersistence` and `SqliteSessionPersistence`. Resume already calls `prepare()` through `AgentLoop.create()`. Read-only product paths call `inspect()` directly or through their owning query service, and physical watermark consumers call `readFrom()`. Tests and the generated Cordis catalog therefore keep a fourth public lifecycle operation alive after its production role disappeared.

The overlap is not harmless. A caller choosing `load()` can commit cold repair without owning the unpublished preparation, while `inspect()` with the same return type is deliberately non-mutating. The name does not expose that difference, and every backend, shared contract, subsystem document, and model-visible API catalog must continue to explain both paths.

## Proposal

Remove `SessionPersistence.load(id)`, `PersistenceCoordinator.load(id)`, and the JSONL and SQLite forwarding methods. Remove the base class's `prepare()`-through-`load()` fallback and make `prepare(id, signal?)` an abstract provider obligation. Regenerate the Cordis API catalog and update persistence documentation so the public read lifecycle has three distinct operations:

- `prepare()` owns one unpublished `Session`, commits required cold repair, and is the only resume/publication entry.
- `inspect()` borrows an immutable logical view and never commits repair.
- `readFrom()` returns a detached physical suffix and neither prepares nor repairs a Session.

`SessionInspection` remains because `inspect()` still returns it. `SessionPreparation`, revision validation, reservation, repair commit, and cursor attachment remain coordinator-owned. Both `JsonlSessionPersistence` and `SqliteSessionPersistence` remain first-party Service Providers and continue to share the same coordinator; this proposal does not merge backends, duplicate repair logic, or weaken their append, flush, HMR, shutdown, or format contracts.

The removal is expected to delete roughly 50-60 authored production/API lines: the default fallback and abstract method in `packages/session/session-persistence/src/index.ts`, the coordinator entry in `packages/session/session-persistence/src/coordinator.ts`, and the two provider forwarders. Test changes are primarily semantic migration rather than deletion.

## Current consumer inventory

The exact fixed production inventory is:

- `SessionPersistence.prepare()` calls `this.load()` only in the compatibility fallback in `packages/session/session-persistence/src/index.ts`.
- `JsonlSessionPersistence.load()` and `SqliteSessionPersistence.load()` only forward to `PersistenceCoordinator.load()` in their respective `src/index.ts` files.
- `PersistenceCoordinator.load()` has no production caller other than those two forwarders.
- `AgentLoop.create()` resumes through `persistence.prepare()` in `packages/core/agent-loop/src/index.ts`.
- Current direct read-only Consumers include message feedback and experimental agent-team membership paths through `sessionPersistence.inspect()`; message feedback uses `readFrom()` when it needs a detached stored replay. Host and session-query paths consume their own read/query service rather than `load()`.

Tests use `load()` in three different roles and must not be migrated mechanically:

1. Pure postcondition reads in `packages/core/agent-loop/tests/resume.spec.ts`, `packages/subagent/subagent/tests/continuation.spec.ts`, `packages/subagent/subagent/tests/continuation-inheritance.spec.ts`, session-title tests, and most JSONL/Zstandard/backend assertions should use `inspect()` once no repair commit is under test.
2. Shared service and coordinator contracts in `packages/session/session-persistence/tests/contract.ts`, `coordinator-contract.ts`, and `persistence.spec.ts` must remove the compatibility-method contract while retaining corruption, version, legacy-normalization, revision, reservation, live-authority, and HMR coverage under the operation that owns each behavior.
3. Cold-recovery proofs in `coordinator-contract.ts`, JSONL/Zstandard tests, and `packages/session/session-checkpoint-policy/tests/crash-recovery.e2e.ts` must call `prepare()`, assert the repaired `preparation.session`, release or publish that preparation, then remount or otherwise obtain an independent stored view before asserting that repair was durable. Replacing these calls with `inspect()` alone would only prove synthetic in-memory balancing and is not acceptable.

## Ownership and verification matrix

| Contract | Owning operation after removal | Required verification |
| --- | --- | --- |
| Cold logical observation without writes | `inspect()` | Both backends return upgraded, validated, deeply frozen views; torn tails and synthetic closers remain uncommitted. |
| Cold repair and resume publication | `prepare()` | Both backends commit torn-tail truncation and interrupted-turn closers, reserve the exact Session, release on failed setup/cancellation, and publish only that reservation. |
| Durable repair proof | `prepare()` followed by an independent read after release/remount | A fresh provider view contains the committed closers, the next append starts at the repaired cursor, and a second repair is not written. |
| Live-session durability | Explicit `ctx.sessions.flush(session)` plus `inspect()` or a fresh stored read | A balanced live snapshot becomes durable; an active open turn is not reclassified as interrupted. The removed `load()`-specific open-turn rejection is not recreated elsewhere. |
| HMR adoption | Existing coordinator adoption and backend hooks | Stored prefixes, live suffixes, torn-fragment truncation, and the rule against repairing an active turn remain covered for JSONL and SQLite. |
| Detached suffix reads | `readFrom()` | Watermark, seek/sequential, legacy-prefix fallback, cancellation, and unknown-event refusal behavior remain unchanged. |
| Provider equivalence | Shared persistence contract | JSONL and SQLite pass the same prepare/inspect/readFrom, repair, lifecycle, and shutdown matrix without backend-specific repair code. |

## Alternatives considered

**Keep `load()` as a convenient mutating read.** This avoids test migration and preserves the pre-release extension surface, but the only fixed users are tests. It keeps two same-shaped logical reads whose critical difference is a hidden write and retains a lifecycle operation no production workflow selects.

**Make `load()` an alias for `inspect()`.** Rejected because existing callers and documentation define `load()` as committing repair. Silently changing it to non-mutating would preserve the spelling while breaking its only distinct contract and could make recovery tests pass without proving durability.

**Move repair commit into `inspect()`.** Rejected because history pagination and authorization reads must remain non-mutating and must not claim a preparation or change a durable artifact. The preparation owner already provides the correct exclusive commit boundary.

**Fold `prepare()`, `inspect()`, or `readFrom()` together, or merge the two backends.** Rejected because these seams have different ownership, mutation, caching, and bounded-read contracts. This proposal removes one superseded compatibility entry; it does not reopen the persistence architecture, shared coordinator, or backend decisions.

## Acceptance criteria

- `SessionPersistence`, `PersistenceCoordinator`, JSONL, SQLite, generated catalogs, and current documentation contain no `load(id)` persistence operation.
- Exact production searches show `prepare()` as the resume and repair owner, `inspect()` as the logical read owner, and `readFrom()` as the detached suffix owner.
- `prepare()` is an explicit provider obligation; both first-party providers implement it through the existing shared coordinator.
- Shared contracts exercise both JSONL and SQLite and retain cold repair, revision freshness, exclusive reservation, HMR adoption, live-authority, cancellation, shutdown quiescence, format refusal, and legacy normalization coverage.
- Hard-crash and torn-tail tests prove repair durability through `prepare()` plus an independent post-repair stored view; no repair test substitutes `inspect()` for a commit proof.
- Tests that only observe already-durable state use `inspect()` or `readFrom()` and no longer preserve `load()` as a test convenience.
- Typecheck, coverage, generated catalogs, snapshots, documentation sync, module-graph verification, build, and hygiene pass.

## Risks

Third-party `SessionPersistence` providers that relied on the default `prepare()` fallback will fail to compile and must implement preparation ownership, cancellation, repair commit, and release explicitly. The repository is pre-release and has no fixed such provider, but model-written Cordis mounts and downstream embedders lose a discoverable method; this is an intentional API contraction.

The main implementation risk is weakening recovery evidence while converting tests. `inspect()` returns the same logical event shape with in-memory synthetic closers, so a naive replacement can appear correct even when nothing was repaired on disk. Every mutating recovery scenario must cross a release/remount or equivalent independent-read boundary. The change must also avoid moving repair into Consumers, duplicating it across JSONL and SQLite, or altering coordinator retirement and shutdown ordering.

Removing `load()` also removes its special live-session behavior: flushing and returning a balanced live snapshot while rejecting an open live turn. No production Consumer uses that combined operation. Callers that need durability must request `ctx.sessions.flush(session)` explicitly; callers that need an observational live view use `inspect()`, which may legitimately include an open turn.
