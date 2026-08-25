# Agent Note: 删除 SessionPersistence load 兼容 API

Status: proposed

[English](2026-08-25-remove-session-persistence-load.md) | 中文

## Problem

`SessionPersistence` 暴露了四种物化持久事件的方式；它们返回的形状相互重叠，但 ownership 不同：`prepare()` 预留 resume 所使用的精确未发布 `Session` 并提交冷恢复，`inspect()` 借用不可变逻辑视图而不提交恢复，`readFrom()` 读取脱离 Session 的物理 suffix，`load()` 则仅为返回另一份不可变逻辑视图而提交恢复。[Session preparation 决策](../../implemented/architecture/2026-08-05-session-preparation.zh.md)曾把 `load()` 保留为兼容 API，并提供一份通过它重建 preparation 的默认 `prepare()`。

没有固定的生产 Consumer 调用这项兼容操作。生产源码中的引用只剩 Service Definition 的默认 `prepare()` fallback、`PersistenceCoordinator.load()`，以及 `JsonlSessionPersistence` 和 `SqliteSessionPersistence` 上的转发方法。Resume 已通过 `AgentLoop.create()` 调用 `prepare()`。只读产品路径直接调用 `inspect()` 或通过其所属 query service 调用，而物理 watermark Consumer 使用 `readFrom()`。因此，只剩测试和生成的 Cordis 目录维持第四项公共生命周期操作。

这种重叠并非无害。选择 `load()` 的调用方可以在不拥有未发布 preparation 的情况下提交冷恢复，而返回类型相同的 `inspect()` 被刻意定义为不变更存储。方法名没有体现这一差别，并迫使每个 backend、共享 contract、子系统文档和模型可见 API 目录继续解释两条路径。

## Proposal

删除 `SessionPersistence.load(id)`、`PersistenceCoordinator.load(id)`，以及 JSONL 与 SQLite 上的转发方法。删除基类通过 `load()` 实现 `prepare()` 的 fallback，并把 `prepare(id, signal?)` 改成抽象的 provider 义务。重新生成 Cordis API 目录并更新持久化文档，使公共读取生命周期只保留三项边界清晰的操作：

- `prepare()` 拥有一个未发布 `Session`、提交所需冷恢复，并且是唯一的 resume/发布入口。
- `inspect()` 借用不可变逻辑视图，永不提交恢复。
- `readFrom()` 返回脱离 Session 的物理 suffix，既不准备也不修复 Session。

`SessionInspection` 仍然保留，因为 `inspect()` 继续返回它。`SessionPreparation`、revision 验证、预留、repair commit 和 cursor attach 继续归 coordinator 所有。`JsonlSessionPersistence` 与 `SqliteSessionPersistence` 都继续作为第一方 Service Provider，并继续共享同一个 coordinator；本提案不合并 backend、不复制修复逻辑，也不削弱其 append、flush、HMR、shutdown 或格式 contract。

预计本次删除约 50-60 行手写 production/API 代码：`packages/session/session-persistence/src/index.ts` 中的默认 fallback 与抽象方法、`packages/session/session-persistence/src/coordinator.ts` 中的 coordinator 入口，以及两个 provider 的转发方法。测试改动主要是语义迁移，而非删除。

## Current consumer inventory

固定生产调用清单如下：

- `packages/session/session-persistence/src/index.ts` 中，只有兼容 fallback `SessionPersistence.prepare()` 调用 `this.load()`。
- `JsonlSessionPersistence.load()` 与 `SqliteSessionPersistence.load()` 在各自的 `src/index.ts` 中仅转发到 `PersistenceCoordinator.load()`。
- 除这两个转发方法外，`PersistenceCoordinator.load()` 没有生产调用方。
- `packages/core/agent-loop/src/index.ts` 中的 `AgentLoop.create()` 通过 `persistence.prepare()` 恢复 Session。
- 当前直接只读 Consumer 包括通过 `sessionPersistence.inspect()` 读取的 message feedback 与 experimental agent-team membership 路径；message feedback 在需要脱离 Session 的存储回放时使用 `readFrom()`。Host 与 session-query 路径消费自己的 read/query service，而不是 `load()`。

测试以三种不同角色使用 `load()`，不能机械替换：

1. `packages/core/agent-loop/tests/resume.spec.ts`、`packages/subagent/subagent/tests/continuation.spec.ts`、`packages/subagent/subagent/tests/continuation-inheritance.spec.ts`、session-title 测试，以及大多数 JSONL/Zstandard/backend 断言中的纯后置条件读取，在不验证 repair commit 时应改用 `inspect()`。
2. `packages/session/session-persistence/tests/contract.ts`、`coordinator-contract.ts` 与 `persistence.spec.ts` 中的共享 service/coordinator contract 应删除兼容方法 contract，同时把 corruption、version、legacy normalization、revision、reservation、live authority 和 HMR 覆盖保留在各自 owner 操作之下。
3. `coordinator-contract.ts`、JSONL/Zstandard 测试以及 `packages/session/session-checkpoint-policy/tests/crash-recovery.e2e.ts` 中的冷恢复证据必须调用 `prepare()`，断言修复后的 `preparation.session`，释放或发布该 preparation，然后 remount 或以其他方式取得独立存储视图，再断言 repair 已持久化。仅把这些调用换成 `inspect()` 只能证明内存中的合成配平，不可接受。

## Ownership and verification matrix

| Contract | 删除后的 owner 操作 | 必需验证 |
| --- | --- | --- |
| 不写存储的冷逻辑观察 | `inspect()` | 两个 backend 都返回已升级、已验证、深冻结的视图；撕裂尾部与合成 closer 保持未提交。 |
| 冷恢复与 resume 发布 | `prepare()` | 两个 backend 都提交 torn-tail 截断与 interrupted-turn closer，预留精确 Session，在 setup 失败/取消时释放，并且只发布该 reservation。 |
| repair 持久性证据 | `prepare()` 后释放/remount，再独立读取 | 新 provider 视图包含已提交 closer，下一次 append 从修复后 cursor 开始，并且不会重复写入第二次修复。 |
| 活跃 Session 持久性 | 显式 `ctx.sessions.flush(session)`，随后 `inspect()` 或新的存储读取 | 平衡的活跃快照成为 durable；活跃开放轮次不会被重新归类为 interrupted。不会在别处重建已删除的 `load()` 专属 open-turn rejection。 |
| HMR adoption | 现有 coordinator adoption 与 backend hook | JSONL 与 SQLite 继续覆盖 stored prefix、live suffix、撕裂片段截断，以及不得修复活跃轮次的规则。 |
| 脱离 Session 的 suffix 读取 | `readFrom()` | Watermark、seek/sequential、legacy-prefix fallback、取消和未知事件拒绝行为保持不变。 |
| Provider 等价性 | 共享 persistence contract | JSONL 与 SQLite 通过相同的 prepare/inspect/readFrom、repair、lifecycle 与 shutdown 矩阵，且没有 backend 专属修复代码。 |

## Alternatives considered

**把 `load()` 保留为方便的变更型读取。** 这能避免测试迁移并保留预发布扩展表面，但唯一的固定用户是测试。它会保留两种返回形状相同、关键差别却是隐藏写入的逻辑读取，并继续维持生产工作流不再选择的生命周期操作。

**让 `load()` 成为 `inspect()` 的别名。** 不采用，因为现有调用方与文档把 `load()` 定义为提交恢复。静默改成不变更存储，只会保留拼写、破坏它唯一的独特 contract，还可能让恢复测试在未证明持久性的情况下通过。

**把 repair commit 移入 `inspect()`。** 不采用，因为历史分页与授权读取必须保持不变更存储，不能 claim preparation 或改变 durable artifact。Preparation owner 已提供正确的独占提交边界。

**合并 `prepare()`、`inspect()` 或 `readFrom()`，或合并两个 backend。** 不采用，因为这些 seam 具有不同的 ownership、mutation、cache 和有界读取 contract。本提案只删除一项已被取代的兼容入口，不重开持久化架构、共享 coordinator 或 backend 决策。

## Acceptance criteria

- `SessionPersistence`、`PersistenceCoordinator`、JSONL、SQLite、生成目录和当前文档中不再存在持久化 `load(id)` 操作。
- 精确生产搜索显示：`prepare()` 是 resume 与 repair owner，`inspect()` 是逻辑读取 owner，`readFrom()` 是脱离 Session 的 suffix owner。
- `prepare()` 成为显式 provider 义务；两个第一方 provider 都通过现有共享 coordinator 实现它。
- 共享 contract 同时覆盖 JSONL 与 SQLite，并保留 cold repair、revision freshness、独占 reservation、HMR adoption、live authority、取消、shutdown quiescence、格式拒绝和 legacy normalization 证据。
- Hard-crash 与 torn-tail 测试通过 `prepare()` 加独立 post-repair 存储视图证明 repair 持久性；任何 repair 测试都不能用 `inspect()` 代替 commit proof。
- 仅观察已持久化状态的测试改用 `inspect()` 或 `readFrom()`，不再把 `load()` 当作测试便利保留。
- Typecheck、coverage、生成目录、snapshot、文档同步、module graph 验证、build 与 hygiene 全部通过。

## Risks

依赖默认 `prepare()` fallback 的第三方 `SessionPersistence` provider 将无法编译，必须显式实现 preparation ownership、取消、repair commit 和 release。仓库仍处于预发布阶段且没有固定的这类 provider，但模型编写的 Cordis mount 与下游 embedder 会失去一项可发现方法；这是有意的 API 收缩。

主要实施风险是转换测试时削弱恢复证据。`inspect()` 返回相同的逻辑事件形状并包含内存合成 closer，因此天真的替换可能在磁盘没有得到修复时仍显得正确。每个变更型恢复场景都必须跨越 release/remount 或等价的独立读取边界。本次变更还必须避免把 repair 移入 Consumer、在 JSONL 与 SQLite 间复制 repair，或改变 coordinator retirement 与 shutdown 顺序。

删除 `load()` 还会删除它对活跃 Session 的特殊行为：flush 并返回平衡的活跃快照，同时拒绝开放的活跃轮次。没有生产 Consumer 使用这项组合操作。需要 durability 的调用方必须显式请求 `ctx.sessions.flush(session)`；需要观察活跃视图的调用方使用 `inspect()`，其结果可以合法包含开放轮次。
