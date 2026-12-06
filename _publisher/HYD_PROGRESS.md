# 行业份额初报（现有「行业 ETF 复盘」任务）

交易日早间、午间及收盘后都可运行，无需等到 12:15。在现有云端任务增加早间和收盘后触发，不另开一套同时写入的任务。用交易日历确定 as_of 和 sse_corresponding；输入名单要有当天完整行业分类和代码，不要求每只已有当天详情。不要把已到子集当作母样本，也不要给上一期快照改名。

在博客仓库，用现有 A-ETF-Analysis 环境执行（替换大写路径）：

```sh
python _publisher/hyd_progress.py --snapshot DATED_ROSTER_JSON --analysis A_ETF_ANALYSIS_DIR --cache-dir PRIVATE_PERSISTENT_CACHE
```

名单结构沿用 build_hyd.py 的 as_of、sse_corresponding、universe_count 和 d1.sectors[].funds[].code。名单步骤必须在全量详情验齐之前执行。缓存放在任务的持久磁盘，不进仓库。每个日期单独缓存，串行重跑，补采最近未结日期再采当日。第一次部署发布脚本和静态页面；以后初报仅在 `hyd/progress.json` 有变时发布这一文件。新的已核验结果在本轮结束后可见；完全无新增不发版。无可比数据不覆盖上一期。

完整行业页和全市场日报保留各自原有对齐检查。不要因为初报成功就重建全市场日报，或发布逆势吸筹信号。完整行业页追到初报日期后，初报自动隐藏。验收：记录线上初报日期、已核验/总数、上次完整日报日期和下一次运行时间。
