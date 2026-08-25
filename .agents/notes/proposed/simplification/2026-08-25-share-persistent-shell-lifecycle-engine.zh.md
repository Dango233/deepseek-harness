# Agent Note: 为持久 shell 方言共享一个生命周期引擎

Status: proposed

[English](2026-08-25-share-persistent-shell-lifecycle-engine.md) | 中文

## 问题

`@deepseek-ai/dsh-tool-bash-persistent` 与 `@deepseek-ai/dsh-tool-pwsh-persistent` 有意互为镜像，但当前镜像重复的已不只是 shell 语法，而是所有权敏感的部分。两者的生产源码合计 986 行，重复实现了 owner 作用域的 shell registry、未发布创建追踪、插件与 owner 清理、按 owner 串行化、命令 deadline 循环、scrollback 分页、部分输出恢复、reset 路径和工具注册；两套测试又增加了 1,574 行。正如[基于 terminal seam 的持久 pwsh 决策](../../implemented/architecture/2026-08-11-pwsh-persistent-pty.zh.md)所记录，在其生命周期形状仍未稳定时复制 PowerShell 实现是正确选择，但继续让两份代码独立存在，会让每次生命周期修复都必须做两次相同修改并维护两套相同故障矩阵。

这种重复存在于生产路径中，而不是测试脚手架。CLI minimal preset 在 POSIX 上挂载 `tool-bash-persistent`，在 Windows 上挂载 `tool-pwsh-persistent`；package catalog 发布两个面向模型的工具；JSON-RPC 示例挂载持久 bash 叶。它们下方的 terminal backend 已经把 bash 与 pwsh 表达为同一个 owner-scoped PTY provider 的两个方言。更早的[pwsh 工具 bash 对齐决策](../../implemented/feature/2026-08-02-pwsh-tool-bash-parity.zh.md)明确把共享 base 延后到 persistent-PTY twin 让抽象形状可观察之时；该条件现在已经满足。

## 提案

在 `packages/shell/` 下引入一个中立的持久 shell 生命周期引擎，并把现有 bash 与 pwsh 包收缩为薄公开叶。叶继续保留当前包名、Loader 约定、面向模型的工具名、描述、参数文字、平台 composition 行和方言专属测试。每个叶向引擎提供一个闭合的 dialect policy；该 policy 拥有 marker 语法、命令引用与包装、初始化输入、完成结果抽取、部分输出清理、prompt 或 stdin-read readiness、reset 与状态文字，以及方言专属 timeout code。引擎只拥有当前已逐调用完全相同的行为。

共享引擎拥有工具注册、按 owner 串行化、保留 scrollback 分页、输出裁剪、命令轮询循环和 owner-scoped session cache。它必须保持为两个叶的内部实现依赖，而不是第三个面向模型的工具。工具 schema 与 CLI composition 都不新增 dialect selector，terminal service 继续作为已发布 session 与 backend 清理的权威 owner。

### 所有权与生命周期不变量

引擎必须把当前每个 sentinel 保留为不同转换的 owner。`pending: WeakMap<Agent, Promise<TerminalSessionId>>` 合并同一 owner 的并发未发布 session 请求；`creating: Set<Promise<TerminalSessionId>>` 让插件 teardown 等待尚未进入 `live` 的创建；`live: Map<Agent, TerminalSessionId>` 只缓存已成功发布的 terminal identity；`ownerCleanupInstalled: WeakSet<Agent>` 防止重复安装 owner effect；生命周期 `AbortController` 在插件 scope dispose 时取消 allocation。按 owner 的 promise queue 继续串行化命令，同时不得把一次失败命令变成失败的 queue tail。

terminal registry 而非共享引擎继续作为资源权威。生产 allocation 链是 `bash|pwsh tool leaf -> serialized(owner) -> persistentShells.get() -> TerminalSessionService.spawn() -> terminal-bash dialect backend -> subprocess-local terminal handle`。只有 `spawn()` 发布成功后，引擎才能缓存 session id。未发布 backend rollback、重名 reservation、close 去重和进程树完全停稳继续属于 `TerminalSessionService` 及其 backend。工具中的 owner effect 只删除自身 cache 条目，因为 terminal registry 的 exact-owner effect 拥有关闭 session 的职责；插件 dispose 则先 abort lifecycle，等待所有 `creating` promise，再等待关闭每个 `live` session，最后才清空 cache。

reset 继续是被等待的所有权转移，不能只是删除 map 后声称已经清理。初始化失败、send 失败、timeout、abort 和已观察到的 shell exit 都要删除缓存 identity，并在 registry 仍拥有该 identity 时等待 `ctx.terminals.kill()`。terminal close 失败必须继续 reject，同时 registry 保留可重试的 closing record；引擎不能吞掉该失败或声称已经完全停稳。现有 `TerminalBackendCleanupError` 和未发布 spawn cleanup 协议保持不变。

命令循环必须保留当前 first-terminal arbitration 顺序。发送前重新观察已经 exited 的 session；一次 send settle 后读取 incremental 与 retained output，区分引擎自己的 timeout 与上游 abort，在把同一次已 settle send 当作 session exit 前先接受有效的 nonce-and-status completion marker，然后应用方言 readiness 规则（bash 为 `stdin_read`，pwsh 为 controlled prompt completion）。timeout 与 abort 在返回或抛出前 reset shell；shell exit 先渲染捕获输出，再附 reset notice。dialect policy 可以实现这些语法与 readiness 差异，但不得重排 timeout、abort、marker completion、session exit 或 readiness。

### 生产消费方与兼容边界

必须保持源码兼容的直接生产消费方包括 `apps/cli/config/agent-presets/minimal/agent.cordis.yml` 中按平台 gated 的行、`apps/cli/package.json` 与 `examples/package.json` 中的 workspace 依赖、`examples/jsonrpc-agent/minimal.cordis.yml` 中的 `tool-bash-persistent` 行，以及 `scripts/gen-tool-catalog.ts` 中的两个条目。生成 catalog 与 keyless snapshot 是兼容性证据，不是保留重复实现的理由。测试与 package README 不是生产调用方，但必须更新为描述共享引擎，同时不得削弱两个公开包约定。

本提案不删除任何公开包。`@deepseek-ai/dsh-tool-bash-persistent` 继续注册 `bash`；`@deepseek-ai/dsh-tool-pwsh-persistent` 继续注册 `pwsh`；当前 `Config` 字段和默认值继续成员一致；每个受支持平台继续只挂载一个叶。中立引擎不导出额外模型工具，也不直接挂载到 composition。

### 预计净删除

测得的起始表面是两个 `src/index.ts` 中 986 行生产代码，加上 loader-composition 与工具测试中的 1,574 行。扣除中立引擎、dialect policy 和薄叶的新增成本后，预计净删除 300–450 行生产代码、总计 700–1,100 行。如果把 manifest、测试和文档全部计入后，实际删除少于 250 行生产代码或总计 500 行，则该实现不满足本简化提案：新的所有权层成本高于它替代的重复，应拒绝或收窄本提案。

## 曾考虑的替代方案

**保留有意设计的镜像。** 在持久 PowerShell 语义、ConPTY readiness、wrapper echo 与 reset 行为仍属新设计时，复制 bash 实现是最短且安全的路径。现在它已不能隔离方言风险：重复的 owner registry、teardown、queue、deadline、分页和状态循环与方言无关，其中任何 bug 修复都可能在两个已交付平台路径间漂移。

**用一个面向模型的工具和公开 dialect config 取代两个叶。** 这会删除更多包表面，但面向模型的约定本身就是 shell 方言：工具名、路径语法、环境变量语法、引用建议、prompt 行为与平台事实都不同。保留两个薄叶，既维持诚实的 schema 和当前包/composition 兼容性，也能删除重复生命周期。

**只抽取 marker、裁剪或 queue helper。** 小 helper 能减少少量代码，却会留下 stateful ownership 与 teardown 的两份副本，而这正是审查成本最高、最容易漂移的部分。重复调用点已经足以定义一个生命周期引擎，不需要推测性的 hook。

**把命令执行移入 `TerminalSessionService`。** terminal registry 拥有通用 session 发布、owner 授权、active-send 排他、rollback 和 quiescent close。shell marker 协议、面向模型的裁剪、reset 消息与命令完成属于消费方 policy；把它们移入 registry 会让平台中立的能力 seam 耦合两个模型工具方言，也不会简化其他 terminal 消费方。

## 验收标准

- bash 与 pwsh 公开包、工具名、schema、Config 字段/默认值、catalog 条目和按平台 gated 的 CLI 行保持兼容，每台 host 恰好挂载一个持久 shell 叶。
- 一个中立引擎成为 `pending`、`creating`、`live`、owner cleanup installation、lifecycle abort、按 owner 串行 queue、scrollback 分页、裁剪和共享命令仲裁循环的唯一生产 owner；精确符号搜索在两个叶中找不到这些机制的第二份实现。
- dialect policy 只包含可观察的 shell 差异：wrapper 与 quoting 语法、marker 抽取、初始化、prompt 或 stdin-read readiness、echo/prompt 清理、timeout code 和模型可见文字。
- 故障注入测试证明并发创建合并、成功与失败后的串行化、owner dispose、未发布创建期间的 plugin dispose、初始化 rollback、send 失败、close 失败传播、timeout reset、上游 abort reset、shell-exit reset、marker 与 exit 仲裁，以及不存在遗留的 live 或未发布 session。
- 共享 keyless 矩阵一次性证明有界输出、lost-prefix 报告、分页、非零 exit 渲染、干净成功和按 owner 隔离；方言套件只保留各自语法/readiness 案例。
- 真实 POSIX bash 测试证明 cwd 与环境持久化、多行和引用命令、`stty -echo` 初始化、native exit status、timeout/abort、`exit` reset、大输出裁剪，以及从 interactive 或 stdin-reading child 返回。
- 真实 Windows ConPTY pwsh 测试证明 prompt bootstrap、PSReadLine wrapper-echo 移除、`$LASTEXITCODE`、terminating PowerShell error、多行与 here-string 输入、cwd 与环境持久化、timeout/abort、`exit` reset 和大输出裁剪。
- Loader composition、keyless tool snapshot、typecheck、coverage、doc-sync、module-graph verification、build 与 hygiene 全部通过，最终 diff 达到最低净删除阈值。

## 风险

主要风险是把可见方言差异变成无法清晰审查其顺序的通用 callback。policy 应尽量保持闭合且数据导向，共享引擎必须保留当前仲裁与清理顺序，而不是提供可重排的 lifecycle hook。第二个风险是共享 fake-terminal 套件带来的虚假信心：POSIX bash 与 Windows ConPTY 必须保留真实 shell 证据，因为 echo、prompt control、signal 行为和 readiness 不同。中立包新增一个所有权边界和依赖边；净删除阈值确保如果它只是搬移同等体量的代码，该边界就不能继续存在。本提案有意放弃重复生命周期的独立演进，同时保留独立的方言语法与模型约定。
