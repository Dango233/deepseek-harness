# Agent Note: 删除已被取代的客户端 Conversation 投影

Status: proposed

[English](2026-08-25-remove-superseded-client-conversation-projections.md) | 中文

## 问题

[Conversation 业务节点组装](../../implemented/architecture/2026-08-09-client-conversation-node-assembly.zh.md)已将 Assistant、Tool、inbox、steering 及其他 Conversation 事件的解释权从客户端 Session 旧有的集中 transcript fold 中移出。`ConversationNodeAssembler` 现在拥有 Context 标识、历史窗口重放、依赖、Location 与发布，`ui-conversation` 下的业务 Definition 则拥有事件含义与最终 Node。旧 fold 的若干文件仍留在 `dsh-client-runtime`，但已无生产路径调用。

精确符号搜索得到如下消费方分类：

| 接口 | 生产消费方 | 非生产消费方 | 当前所有者 |
| --- | --- | --- | --- |
| [`SteeringHistory`](../../../../packages/client/runtime/src/client/sessions/steering-history.ts) | 无。 | 除历史行文外无。 | inbox Definition 折叠 `agent/inbox/spliced`；message Definition 通过 `reader.previous('inbox-next-step')` 分类 user message。 |
| Runtime [`ToolCallTree`](../../../../packages/client/runtime/src/client/sessions/tool-call-tree.ts) 与 `MAX_TOOL_CALL_TREE_DEPTH` | 无。同名的 React `ui-tool/ToolCallTree.tsx` 是另一个仍在使用的组件。 | 仅 `packages/client/runtime/tests/tool-call-tree.client.spec.ts`。 | `ui-conversation` Tool Definition 配对 call/result 事件并折叠 Code Dispatch 拓扑；[客户端 Tool 展示所有者](../../implemented/architecture/2026-08-08-client-tool-presentation-ownership.zh.md)保留 React ToolCallTree 来渲染 root/subcall。 |
| [`PartialAccumulator`](../../../../packages/client/runtime/src/client/sessions/partial.ts) 与 `isVisibleAssistantChunk` | 无。 | 仅 `packages/client/runtime/tests/partial.client.spec.ts`；较早的 Agent Note 行文仍提到该 accumulator。 | Assistant Definition 折叠每个 chunk，并通过 Conversation assembler 选择 animation-frame 发布。 |
| [`assistant-timing.ts`](../../../../packages/client/runtime/src/client/sessions/assistant-timing.ts) 中的 `assistantStepKey`、`indexAssistantStepTiming`、`settledAssistantTiming` 与 `AssistantStepMetadata` | 无。生产代码从该模块仅使用其再导出的 `isTokenDelta`。 | 无专属调用方。 | Assistant Definition 与 Host session projection 各自拥有其暴露的 timing 值。 |
| [`ConversationContext`](../../../../packages/client/runtime/src/client/sessions/conversation-context.ts) 与 `ConversationContextOriginKind` | 无；这些类型只从 Client Runtime 包根再导出。 | 无测试。 | `ConversationNodeContext` 与 `ConversationContextReader` 是仍在使用的引擎约定。 |

五个源文件共 474 行，两个只服务于旧实现的专属测试共 186 行，在保留辅助函数与重接导出之前合计 660 行。测试和旧 Agent Note 陈述只是原实现的证据，不是生产消费方，也不足以支持保留第二条投影路径。

## 提案

删除 `steering-history.ts`、Runtime `tool-call-tree.ts`、`PartialAccumulator`、`isVisibleAssistantChunk`、未使用的 assistant-timing 索引 API 与 `conversation-context.ts`；移除对应包根类型导出以及两份只验证死实现的测试。保留 `emptyAssistantBlock` 这一小型共享 Assistant block 构造函数；若 `partial.ts` 整体删除，则将它迁到仍在使用的 Conversation shape 旁。保留 Client Runtime 包的 `isTokenDelta` 导出，但直接再导出 LLM 所有的函数，不再为此保留 `assistant-timing.ts` 转发壳。

不要删除或收窄 `ConversationNodeAssembler`、`ConversationLocationIndex`、`ConversationNodeDefinition`、`ConversationContextReader`、任何仍在使用的 `ui-conversation` Definition，或 React `ui-tool/ToolCallTree`。本提案只移除已被取代的机械结构；不合并 Chat 与 Trajectory Definition，不改变 Tool call/result 或 Code Dispatch 语义，不改变 animation-frame 合并，也不改变外部 snapshot 行为。

更新仍在事实性实现描述中提及旧 Runtime `ToolCallTree` 或 `PartialAccumulator` 的 implemented Agent Note，同时保留其仍然成立的行为理由，并链接到现有 Conversation Definition 所有者。计入 `emptyAssistantBlock`、`isTokenDelta` 导出与最小 barrel 重接后，预计净删约 640 行。

## 我们放弃什么

被移除的类提供了可脱离 Conversation 引擎独立实例化的白盒投影对象。没有已交付消费方使用这条替代路径；继续保留会要求同时维护两份事件分类、拓扑、timing、中断与 chunk 语义。未来业务行为应通过生产实际执行的 Definition 和 assembler 约定测试；若以后出现第二个生产所有者，再引入真正可复用的投影。

## 曾考虑的替代方案

**将这些文件保留为参考实现。** 拒绝，因为可执行的参考会静默漂移：旧 Tool fold 与 partial fold 已经位于生产调用图之外，而较新的 Agent Note 已将其责任分配给其他所有者。Git 历史与更新后的决策记录足以保存理由，无需继续编译第二份实现。

**随旧投影一并删除 `emptyAssistantBlock`、`isTokenDelta` 或 React ToolCallTree。** 拒绝，因为三者都有当前生产消费方。名字与死代码相邻不代表行为也已死亡；React 组件拥有展示，而非旧 Runtime topology index。

**在清理辅助函数时合并 Chat 与 Trajectory Assistant Definition。** 拒绝，因为 Conversation 架构有意允许针对不同 target 的 Definition 共用一个 assembler。这是独立的所有权决策，删除不可达旧机械结构并不需要它。

## 验收标准

- 精确符号搜索在 active source、测试、包导出与当前实现行文中均找不到 `SteeringHistory`、Runtime `ToolCallTree`、`PartialAccumulator`、`isVisibleAssistantChunk`、未使用的 assistant-timing 索引 API、`ConversationContext` 或 `ConversationContextOriginKind`。
- `emptyAssistantBlock` 与 Client Runtime 的 `isTokenDelta` 导出继续供现有生产消费方使用，且不保留旧 accumulator 或 timing-index 实现。
- `ConversationNodeAssembler`、当前 `ui-conversation` Definition 与 React `ui-tool/ToolCallTree` 仍是上述责任的唯一生产路径。
- 现有 Conversation Definition 与 assembled Web 覆盖继续固定 steering 分类、Assistant streaming/timing、Tool call/result 配对、Code Dispatch 拓扑、中断、历史 prepend/replay 与 root/subcall 渲染。
- typecheck、Client coverage、Web snapshot、文档同步、build 与 hygiene 通过，且无有意的 snapshot 或用户可见行为变化。

## 风险

即使没有已知生产消费方，仓内未发布代码或预发布外部导入方仍可能直接依赖 source path 或包根类型；移除会让这种依赖在编译或导入时失败。更新较早的 implemented Agent Note 时必须保留其仍然成立的行为理由，不能整段删除历史。主要实施风险是把已死的 Runtime `ToolCallTree` 与仍在使用的 React 组件混淆，或在机械删除文件时误删需保留的 Assistant 辅助函数；针对保留符号的显式搜索与 Definition 级覆盖可以约束这两项风险。
