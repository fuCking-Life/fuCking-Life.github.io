前面 s01–s10 的 agent 都有两个共同前提：**同步**（慢命令卡死整轮循环）和**被动**（人不说话它永远静止）。今天学完并实测了 `learn-claude-code` 的 **s11 后台任务**与 **s12 定时调度**，把这两条前提逐个拆开，也亲眼抓出了教学版与生产级设计之间的关键缝隙。

<!--more-->

## 课程版 vs 业界全景：省掉了哪些关键机制？

- **s11（后台任务）**：给 `bash` 加显式参数 `run_in_background=true`，主线程先跑 `PreToolUse` 再起后台线程 + 独立进程组（用于退出清理，**不是沙箱**），主循环立刻拿到占位 `tool_result` 继续干别的；后台跑完把前 500 字摘要放进内存 `_ready` 队列，等下一次 `agent_loop` 调模型前再以 `<task_notification>` 被动注入。
  - **业界省掉的关键机制**：显式后台生命周期控制（如 [Claude Code](https://code.claude.com/docs) 的输出落盘、状态查询、终止与 `Ctrl+B` 切后台）、后台完成后的主动唤醒，以及跨服务异步句柄（[MCP Async Tasks](https://modelcontextprotocol.io)、[OpenAI Responses Background Mode](https://platform.openai.com/docs/guides/background)）。
- **s12（定时调度）**：独立基于 s04 构建（未合并 s11），提供 `schedule_cron / list_crons / cancel_cron`，支持原子写盘 `.scheduled_tasks.json`；拆成「看表员」（1s 扫表投队列）和「派活员」（0.2s 试探非阻塞锁，空闲时跑一轮 `[Scheduled]`）两个后台线程，并用「非主线程自动拒绝交互审批」兜住无人值守安全。
  - **业界省掉的关键机制**：脱离本地进程的持久调度与错过补跑（Claude Code 云端 `/schedule`、[Temporal Schedules](https://docs.temporal.io/workflows#schedules)）、定时轮次独立短会话 + 外部状态文件（心跳模式），以及主动性准入分级（如 `off / observe / auto`）。

## s11 实测：不阻塞背后的竞态与审计盲区

在独立沙箱跑了两幕真实实验：

1. **场景 A（慢命令丢后台 + 并发读文件写总结）**：`t=6.49s` 并发发起 `bash(bg=True, sleep 3 && 输出 626 字)` 和两次 `read_file`，两次读文件仅 0.01s 完成，确实没被 3 秒慢命令卡住。但紧接着暴露了两个真问题：
   - **`PostToolUse` 钩子盲区**：在 `t=6.49s` 返回 79 字占位符 `"[Background task bg_0001 started]..."` 那一刻就触发完了，**根本看不到后台命令最终的真实输出与真实耗时**。
   - **真实竞态错过**：`t=8.20s` 发起最后一次模型调用 Call 4（查队列仍空）；**`t=9.58s` 后台任务在模型思考半路上跑完了**；`t=10.97s` Call 4 依然空手收尾退出 `agent_loop`（比后台完成还晚了 1.39 秒）。模型自己在 `thinking` 里直言：*"There's no tool for that."*
2. **场景 B（只派后台任务就收尾）**：`t=13.30s` agent 确认启动后退出循环；`t=15.13s` 后台跑完进入 `_ready` 队列，系统静默 4.5s 毫无动静，直到模拟用户主动发一句 `"Any updates?"`，结果才被顺手捞出。

> **要点：** 异步后台任务不是“扔出去不管”。只在 `agent_loop` 退出前再补查一次队列，只能捡漏极少数刚好跑完的任务，解决不了异步并发必然带来的**同步汇合（join/wait）**与收尾后完成的问题。可用实现必须补齐两件事：**显式生命周期控制工具**（查状态 / 等完成 / 读落盘全量日志 / 终止）+ **完成事件主动唤醒**；若没有并行独立工作且下游立刻强依赖结果，就不该丢后台。

## s12 实测：双线程防撞车、非主线程拒审与两大隐患

同样在独立沙箱排定下一整分钟触发的 `durable=true` 单次定时任务，并在任务里同时放了安全步骤（读 `status.txt`、写 `heartbeat.log`）与危险步骤（`rm temp_old.txt`）：

- **准点自动触发**：主线程彻底空闲，到整点后 `cron-queue-processor` 拿到非阻塞 `agent_lock` 自动跑起 `[Scheduled]` 轮次；前两步安全操作顺利完成。
- **防重入与避让设计**：拆成「看表员」和「派活员」双线程解耦对表与耗时模型调用；靠 `last_fired`（同分钟不连响 60 次）+ `pending_delivery`（上一趟未签收不重复入队）防重入；派活员用 `agent_lock.acquire(blocking=False)` 避让正在聊天的用户主线程。
- **无人值守安全兜底**：当定时轮尝试 `rm temp_old.txt` 时，`request_permission()` 检测到**当前不在主线程**，直接返回 `"Permission denied: scheduled turns cannot request interactive approval"`，既没弹窗抢终端输入，也保住了目标文件。

同时 trace 里也标红了两个上线必改的隐患：
1. **过早 ack**：定时轮一共跑了 5 次模型调用（Call 5–9），但 `cron_acknowledged` 在 Call 5 第一次返回就把 `.scheduled_tasks.json` 清空成 `[]`——若后续步骤崩溃，at-least-once 实际会丢任务。
2. **上下文混写**：定时轮的 `[Scheduled]` 和全部工具记录直接追加进了主对话 `session_history`（跑一次就涨 10 条消息、2,965 token）。

> **原则：** 挂一个每 10 分钟巡检的循环闹钟，一天 144 次巡检废话灌进主对话，就算挂了压缩（compact），也会反复把主对话的重要约束挤进压缩并稀释信息。定时任务必须拥有**独立的短会话上下文**，跨次状态写进外部状态文件，平时一切正常就安静结束，只在发现异常时发简短通知。

## 下一步

s11 与 s12 的机制与实测已经全部完成，只差收尾的一道思考题（对照设计评审清单旋钮 15：**定时触发与主动式 agent 的边界在哪**），回家补写这 3 行并清一轮复习后，就进入 **s13 多 agent 团队**。
