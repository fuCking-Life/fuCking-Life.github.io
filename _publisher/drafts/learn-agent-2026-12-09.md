今天完成 1 轮复习（8 对 6），随后连下 `learn-claude-code` 的 **s15 整合 Harness** 与 **s16 Workflow 运行时** 两整章——实测里一边抓出了藏在 `system prompt` 里“每秒砸碎一次缓存”的隐形性能杀手、对照 `claw0` s09 真跑了三层重试洋葱故障注入，另一边用真实大模型跑通了并发代码审查流水线与断网断点续跑。阶段 0 现在只剩最后一课 **s17 目标闭环**。

<!--more-->

## 一、s15 整合 Harness：多种机制，一个循环

s15 没有发明新机制，而是把 s01–s14 的 11 套机制与 26 个内置工具全部挂回**同一个 `while True` 循环**——很像 iOS 的 `RunLoop` 或 Node.js 的 `Event Loop`：用户输入、定时任务（cron）、后台任务完成、队友收件箱全都是不同的事件源，统一唤醒这同一个循环跑一轮。循环内部一半机制负责**喂给模型看（context）**，另一半挂在关卡上**拦和兜底（hooks / 权限 / 错误恢复 / 记忆提取）**。

### 1. 综合 5 机制实测抓出“每秒碎一次”的缓存核弹

在独立沙箱里用单次任务同时拉动 `todo_write`、`connect_mcp("docs")`、`bash(run_in_background=true)`、`task` 一次性子 agent 与回合后记忆提取，全部在同一个循环里跑通（并且确认 s15 修掉了 s11 的老问题：`PostToolUse` 等后台真跑完才触发，能看到真实输出）。

但紧接着在 trace 里撞出一颗**整合后才会暴露的隐形性能暗雷**：

- 同一场实验里，使用静态 `system`（221 字）的子 agent，缓存命中率稳步涨到 **75%**（`512 → 640 → 768`）；
- 而工具池已经稳定的主 agent，输入涨到 `4,016` 时，**`cached` 却每一圈死锁在 `256`（命中率跌到 6%）**！
- 翻源码破案：`assemble_system_prompt()` 往 `system` 里拼了一句精确到秒的 `Current time: 2026-12-09T17:07:xx`——**每过 1 秒 `system` 就变一次，把后面整段历史缓存每一圈全部砸碎**。

> **原则：** 绝不要把精确到秒的实时时间戳放进 `system` 前缀！`system` 里最多只写到日期（天粒度），真需要精确时间就放到最新一条 `user` 消息末尾或做成按需工具，否则长程多轮对话会白交整倍 token 税。

### 2. 对照 `claw0` s09 三层重试洋葱：故障注入实测

直接拉来同作者的 [claw0 `s09_resilience.py`](https://github.com/shareAI-lab/claw0/blob/main/sessions/zh/s09_resilience.py)，配 3 个 API Key（`main-key` / `backup-key` / `emergency-key`），依次注入 `overflow`、`rate_limit`、`auth` 三种故障：

- **`overflow`**：被中间层 **Layer 2** 接住，不换 Key（`rotations=0`），原地压缩 1 次后同 Key 成功；
- **`rate_limit`**：穿透 Layer 2 被外层 **Layer 1** 接住，`main-key` 冷却 120 秒，零等待切 `backup-key` 成功；
- **`auth`**：穿透 Layer 2 被外层 **Layer 1** 接住，`backup-key` 冷却 300 秒，立刻切 `emergency-key` 成功。

对照可见 s15 缺了 3 块容错能力：**错误细分类**（不区分瞬时 `429` 与终态 `insufficient_quota`，不认 `401/402/timeout`）、**多 Key 冷却轮换**（以及无法切 Key 时的**落盘保存现场 checkpoint**）、以及**递进多轮溢出压缩**（s15 只试 1 次）。同时要注意：**把三层容错能力挂在单次 `call_llm()` 边界上，比包住整条多步 `while` 循环更安全**，能避免前 4 圈工具已跑完、第 5 圈换 Key 冒泡时丢掉中间进度。

---

## 二、s16 Workflow 运行时：把固定流程打包成工具 + 断点续跑

一句话定义 s16：**把能固化的多步流程打包成一个宿主注册的 `Workflow` 工具——什么时候用仍由模型决定，一旦调用就按确定性脚本一口气跑完**，中间变量留在 Python 内存不塞爆主对话。

### 1. 真模型实测 + 断网断点续跑

用真实大模型跑 `review-changes`（审查藏着 SQL 注入和除零风险的两段代码，走 `pipeline(DIMENSIONS, audit, verify)`）：

- **完整运行**：`3.86s` 跑完 5 次调用（1,979 token），肉眼看到 `pipeline` 不等齐流水线——`audit:security` 刚一结束立刻进 `verify:security` 并完成，早于 `audit:correctness` 结束；
- **全量续跑**：带同一 `runId` 重跑，`0.01s` 完成，5 步全 `status=cached`（**`agents=0, tokens=0`**）；
- **模拟 Verify 阶段断网 → 部分续跑**：s16 等其他并发分支收尾落盘后返回结构化 `status=failed`，`.journal.jsonl` 保住 5 条成功记录；带 `resume_from_run_id` 续跑时 5 条全命中缓存，**只花 1 次调用 / 344 token 补跑失败的那 1 步**。

> **要点：** 并发 Workflow 写 journal 缓存时，key 绝不能用递增编号（1、2、3…），否则并发乱序会让续跑结果张冠李戴；必须用 **`label + prompt + schema` 的内容稳定哈希**。

### 2. 何时写死成固定流程（Workflow），何时交给自主 Agent？

> **原则：** 最硬的分界线就一条——**需不需要大模型的发散探索（也就是“下一步干什么，运行前能不能定死”）**。运行前路径和输出结构已明确的（代码审查流水线、TradingAgents 固定轮次多空辩论），写死成 Workflow 更稳、能并发、省钱且可续跑；下一步依赖上一步运行时发现的（排障、修陌生 bug），才交给自主 Agent 循环。

## 下一步

下次开场清 1 轮复习（重点重考已补全上下文的 `c037` 与 `c068`，记住多 MCP 防破缓存绝不能把查出的工具插回最前面的 `tools` 列表），然后拿下阶段 0 最后一课 **s17 目标闭环（独立判断器）**。
