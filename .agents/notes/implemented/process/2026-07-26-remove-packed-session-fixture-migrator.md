# Agent Note: Remove the packed-session fixture branch migrator

Status: implemented

English | [中文](2026-07-26-remove-packed-session-fixture-migrator.zh.md)

## Problem

The repository's default writers and snapshot check keep session fixtures in the canonical packed-row layout. The temporary `pnpm run migrate:packed-session-fixtures` command existed alongside that permanent enforcement only so in-flight branches carrying older fixture edits could converge without re-recording model output.

Once every such branch was merged, closed, or already canonical, the write command and its branch-convergence instructions had no continuing owner. Keeping a mutation command after its transition ended would add a second apparent maintenance path beside the permanent read-only snapshot check.

## Decision

After a live inventory found zero open pull requests, the repository removes the temporary `scripts/migrate-packed-session-fixtures.ts` CLI and the root `migrate:packed-session-fixtures` package command. The testing policy, ACP snapshot README, packed-row Agent Note, and fixture-specific comments contain no branch-convergence instructions; `scripts/session-fixture-layout.snapshot.ts` gives command-independent canonical-layout guidance.

`scripts/session-fixture-layout.ts`, its unit tests, and `scripts/session-fixture-layout.snapshot.ts` remain. They define and enforce the permanent canonical layout; the branch-facing writer is absent.

## Alternatives considered

**Keep the command indefinitely.** This makes old fixture conversion convenient, but it leaves a repository-wide mutation tool after the only known migration window closes. The read-only gate already supplies the durable behavior and diagnostic.

**Remove the canonicalization module with the CLI.** The module is not transition residue: snapshot CI uses it to discover future fixtures, decode mixed physical records, and compare them with the canonical packed representation. Removing it would also remove enforcement.

**Delete the command immediately when packed rows reached `master`.** Older open branches would then have needed ad hoc scripts or manual snapshot regeneration after retargeting, increasing conflict risk and making decoded-event preservation harder to review. The command remained until the open-branch inventory was empty.

## Verification

- The removal-time live inventory found zero open pull requests, so no branch with session-format JSONL changes depended on the temporary command.
- Outside this decision record, exact repository search finds no temporary CLI, root package command, branch-convergence link, or command-specific diagnostic; the permanent canonicalizer, unit tests, and snapshot check remain.
- The permanent snapshot suite, documentation synchronization, lint, and whitespace validation pass without the temporary command.
- Current documentation describes only the packed default and permanent canonical-layout enforcement.

## Consequences

The repository has one permanent fixture-layout maintenance path: the read-only canonicalizer and snapshot check. A future branch carrying an obsolete unpacked fixture cannot invoke a retained mutation command and must project its fixtures through the canonicalizer directly. Removal depended on live pull-request evidence rather than elapsed time, limiting that cost while eliminating the misleading second path.
