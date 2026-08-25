# Agent Note: Remove superseded Client Conversation projections

Status: proposed

English | [中文](2026-08-25-remove-superseded-client-conversation-projections.zh.md)

## Problem

The [Conversation business-node assembly](../../implemented/architecture/2026-08-09-client-conversation-node-assembly.md) moved interpretation of Assistant, Tool, inbox, steering, and other conversation events out of Client Session's former centralized transcript fold. `ConversationNodeAssembler` now owns Context identity, history-window replay, dependencies, Locations, and publication, while business Definitions under `ui-conversation` own event meaning and final Nodes. Several files from the retired fold remain in `dsh-client-runtime` even though no production path invokes them.

Exact-symbol searches classify the remaining consumers as follows:

| Surface | Production consumers | Non-production consumers | Current owner |
| --- | --- | --- | --- |
| [`SteeringHistory`](../../../../packages/client/runtime/src/client/sessions/steering-history.ts) | None. | None beyond historical prose. | The inbox Definitions fold `agent/inbox/spliced`; the message Definition classifies a user message through `reader.previous('inbox-next-step')`. |
| Runtime [`ToolCallTree`](../../../../packages/client/runtime/src/client/sessions/tool-call-tree.ts) and `MAX_TOOL_CALL_TREE_DEPTH` | None. The similarly named React `ui-tool/ToolCallTree.tsx` is a different, live component. | Only `packages/client/runtime/tests/tool-call-tree.client.spec.ts`. | The `ui-conversation` Tool Definition pairs call/result events and folds Code Dispatch topology; the [Client Tool presentation owner](../../implemented/architecture/2026-08-08-client-tool-presentation-ownership.md) retains the React ToolCallTree for root/subcall rendering. |
| [`PartialAccumulator`](../../../../packages/client/runtime/src/client/sessions/partial.ts) and `isVisibleAssistantChunk` | None. | Only `packages/client/runtime/tests/partial.client.spec.ts`; older Agent Note prose still names the accumulator. | Assistant Definitions fold every chunk and select animation-frame publication through the Conversation assembler. |
| `assistantStepKey`, `indexAssistantStepTiming`, `settledAssistantTiming`, and `AssistantStepMetadata` in [`assistant-timing.ts`](../../../../packages/client/runtime/src/client/sessions/assistant-timing.ts) | None. Production imports from this module use only its `isTokenDelta` re-export. | No dedicated callers. | Assistant Definitions and Host session projections own the timing values they expose. |
| [`ConversationContext`](../../../../packages/client/runtime/src/client/sessions/conversation-context.ts) and `ConversationContextOriginKind` | None; the types are only re-exported from the Client Runtime package root. | No tests. | `ConversationNodeContext` and `ConversationContextReader` are the live engine contracts. |

The five source files contain 474 lines and the two tests dedicated only to the retired implementations contain 186 lines, for 660 lines before retained helpers and export rewiring. Tests and old Agent Note statements are evidence of the former implementation, not production consumers or a reason to preserve a second projection path.

## Proposal

Delete `steering-history.ts`, the Runtime `tool-call-tree.ts`, `PartialAccumulator`, `isVisibleAssistantChunk`, the unused assistant-timing index API, and `conversation-context.ts`; remove their package-root type exports and the two tests that exercise only the dead implementations. Keep `emptyAssistantBlock` as the small shared Assistant-block constructor, rehoming it beside the live conversation shapes if deleting `partial.ts` entirely. Keep the Client Runtime package's `isTokenDelta` export by re-exporting the LLM-owned function directly instead of retaining `assistant-timing.ts` as a forwarding shell.

Do not remove or narrow `ConversationNodeAssembler`, `ConversationLocationIndex`, `ConversationNodeDefinition`, `ConversationContextReader`, any active `ui-conversation` Definition, or the React `ui-tool/ToolCallTree`. The proposal removes superseded machinery only; it does not collapse Chat and Trajectory Definitions, change Tool call/result or Code Dispatch semantics, alter animation-frame coalescing, or change external snapshot behavior.

Update implemented Agent Notes whose factual implementation descriptions still name the retired Runtime `ToolCallTree` or `PartialAccumulator`, while retaining their current behavior rationale and linking it to the owning Conversation Definitions. The expected net deletion is approximately 640 lines after preserving `emptyAssistantBlock`, the `isTokenDelta` export, and minimal barrel rewiring.

## What we give up

The removed classes provide standalone, white-box projection objects that tests can instantiate without the Conversation engine. No shipped consumer uses that alternate path, and keeping it would require maintaining event classification, topology, timing, interruption, and chunk semantics twice. Future business behavior should be tested through its Definition and the assembler contract that production executes; a genuinely reusable projection can be introduced when a second production owner appears.

## Alternatives considered

**Keep the files as reference implementations.** Rejected because executable references drift silently: the old Tool and partial folds already sit outside the production call graph while newer Agent Notes assign their responsibilities elsewhere. Git history and updated decision records preserve the rationale without compiling a second implementation.

**Delete `emptyAssistantBlock`, `isTokenDelta`, or the React ToolCallTree with the old projections.** Rejected because each has current production consumers. Their names being adjacent to dead code does not make their behavior dead, and the React component owns presentation rather than the retired Runtime topology index.

**Merge Chat and Trajectory Assistant Definitions while cleaning the helpers.** Rejected because the Conversation architecture deliberately permits target-specific Definitions over a shared assembler. That is a separate ownership decision and is not required to remove unreachable legacy machinery.

## Acceptance criteria

- Exact-symbol searches find no `SteeringHistory`, Runtime `ToolCallTree`, `PartialAccumulator`, `isVisibleAssistantChunk`, unused assistant-timing index API, `ConversationContext`, or `ConversationContextOriginKind` in active source, tests, package exports, or current implementation prose.
- `emptyAssistantBlock` and the Client Runtime `isTokenDelta` export remain available to their existing production consumers without retaining the old accumulator or timing-index implementations.
- `ConversationNodeAssembler`, current `ui-conversation` Definitions, and the React `ui-tool/ToolCallTree` remain the only production paths for the responsibilities named above.
- Existing Conversation Definition and assembled Web coverage continues to pin steering classification, Assistant streaming/timing, Tool call/result pairing, Code Dispatch topology, interruption, history prepend/replay, and root/subcall rendering.
- Typecheck, Client coverage, Web snapshots, documentation synchronization, build, and hygiene pass with no intentional snapshot or user-visible behavior change.

## Risks

An unpublished in-repository or pre-release external importer may have reached into source paths or package-root types despite the absence of a known production consumer; removal will make that dependency fail at compile or import time. Updating older implemented Agent Notes must preserve their still-current behavioral rationale rather than deleting history wholesale. The principal implementation risk is confusing the dead Runtime `ToolCallTree` with the live React component or removing the retained Assistant helpers during mechanical file deletion; explicit retained-symbol searches and Definition-level coverage bound both risks.
