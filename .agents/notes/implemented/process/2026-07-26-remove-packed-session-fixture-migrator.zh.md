# Agent Note: 移除打包会话 fixture 分支迁移器

Status: implemented

[English](2026-07-26-remove-packed-session-fixture-migrator.md) | 中文

## 问题

仓库的默认写入器和快照检查会使会话 fixture（测试前置数据）保持规范打包行布局。临时命令 `pnpm run migrate:packed-session-fixtures` 曾在该永久强制机制之外存在，唯一原因是让携带旧版 fixture 改动的在途分支无需重新录制模型输出即可收敛。

每个此类分支均已合并、关闭或符合规范后，写入命令及其分支收敛指引便不再有持续维护者。过渡结束后继续保留会修改仓库内容的命令，会在永久只读快照检查旁增加第二条看似有效的维护路径。

## 决策

实时清单确认开放 PR（Pull Request）数量为零后，仓库移除了临时 CLI `scripts/migrate-packed-session-fixtures.ts`，以及根包提供的 `migrate:packed-session-fixtures` 命令。测试政策、ACP 快照 README、打包行 Agent Note 和 fixture 专用注释均不再包含分支收敛指引；`scripts/session-fixture-layout.snapshot.ts` 提供与具体命令无关的规范布局指引。

`scripts/session-fixture-layout.ts`、其单元测试和 `scripts/session-fixture-layout.snapshot.ts` 均予以保留。它们定义并强制执行永久规范布局；面向分支的写入器不再存在。

## 曾考虑的替代方案

**无限期保留该命令。** 这会让旧 fixture 转换更方便，但也会在唯一已知迁移窗口关闭后，留下一个仓库级写入工具。只读门禁已经提供可长期保留的行为与诊断。

**随 CLI 一同移除规范布局转换模块。** 该模块不是过渡残留：快照 CI 使用它发现未来 fixture、解码混合物理记录，并与规范打包表示进行比较。移除该模块也会移除强制机制。

**打包行进入 `master` 后立即删除命令。** 较旧的开放分支在调整目标分支后，只能使用临时脚本或手动重新生成快照，这会增加冲突风险，也会让解码事件保真度更难评审。因此该命令一直保留到开放分支清单为空。

## 验证

- 移除时的实时清单确认开放 PR 数量为零，因此没有携带会话格式 JSONL 改动的分支依赖临时命令。
- 除本决策记录外，精确仓库搜索找不到临时 CLI、根包命令、分支收敛链接或仅适用于该命令的诊断；永久规范布局转换器、单元测试和快照检查仍然保留。
- 永久快照套件、文档同步、lint 和空白校验在没有临时命令的情况下通过。
- 当前文档仅描述打包默认值和永久规范布局强制机制。

## 后果

仓库只保留一条永久 fixture 布局维护路径：只读规范布局转换器与快照检查。未来若有分支携带过时的非打包 fixture，便无法调用保留的修改命令，而必须直接通过规范布局转换器投影 fixture。此次移除依据实时 PR 证据而非经过的时间，在限制这项成本的同时消除了具有误导性的第二条路径。
