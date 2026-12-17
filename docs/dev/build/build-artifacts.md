# 构建产物归档

CI／Release 使用 buildtools 将本次安装包、构建日志和提交摘要归档到 MinIO。CI 的 `main` 分支自动上传，Release 默认关闭。GitHub Release 保留原有构建流程。客户端通过当前云服务获取对应平台与渠道的最新版，归档不会自动发布。开启「加入预览体验」后仅接收测试版，退出后仅接收稳定版。macOS 在复核发布资格后打开对应的 DMG 下载链接。请将正式发布文件放在归档清理范围以外。

- CI 在 `main` 分支 push 或手动运行时自动上传；其他分支及 PR 构建不上传，也不受仓库上传变量影响。
- Release 手动运行时勾选 `upload`，或将仓库变量 `TERMOUS_UPLOAD_ARTIFACTS` 设为 `true` 开启上传。
- 仓库 Secrets 配置 `TERMOUS_MINIO_ACCESS_KEY`、`TERMOUS_MINIO_SECRET_KEY`，临时凭据可再配置 `TERMOUS_MINIO_SESSION_TOKEN`。
- 位置沿用 buildtools 的 `upload` 配置，默认地址 `https://s3.drive.k8x.net/`、桶 `termous-build`、前缀 `desktop`。

本地、CI、Release 和显式补传统一使用北京时间目录：`desktop/YYYY-MM-DD/HH-mm-ss_<运行身份>/<平台>/<阶段>/`。同一工作流 attempt 的三平台、各阶段、安装包和失败日志合为一份；重跑 attempt 为新份。各构建 job 通过只读 Actions API 取得当前 attempt 开始时间，部分重跑不会借用上次成功 job 的旧时间。安装包继续使用标准产品名、版本、平台和架构，不追加 CI 或时间后缀。

相同 endpoint、bucket、prefix 下，全部来源合计保留最新七份。超过后按构建开始时间永久删除整份 MinIO 副本的所有版本和删除标记，并清理没有其他子对象的空目录占位。旧 UTC 目录不搬迁，参与同一预算自然淘汰；未知布局保留。租约基于存储服务时间，避免不同上传机器的时钟偏差；服务时间无效或索引被删除标记隐藏时拒绝继续。活动上传暂时保护，成功结束释放；失败收口保留最多十五分钟排空保护，崩溃未收口等待两小时硬期限和十五分钟排空缓冲，由下次清理回收。未产生对象的空登记不占七份预算，保护期结束后确认回收。已淘汰运行拒绝迟到补传复活。本地文件与 GitHub Release 不参加这项清理。

构建失败时只归档本次失败摘要及日志；取消工作流或没有生成本次报告时不上传。仅独立上传和 `archive-retention` 收尾清理步骤获得 MinIO 凭据，正常构建步骤始终禁用自动上传。收尾 job 和本地 `build.py prune-archives --config ...` 使用同一实现，不把共享预算限定为 CI。

上传失败会使任务失败，Release 保持 Draft。本地文件保留，可使用 buildtools 的独立 `upload --config ... --report ...` 命令补传，不重复构建，也不扫描最近一次运行。文件变化或被清理后不能补传旧报告。

完整配置、权限、目录和故障处理见 [buildtools 归档说明](https://github.com/Countra/termous-buildtools/blob/main/docs/artifact-archive.md)。

切换前结束旧版上传任务，并同步更新本地 buildtools 与工作流。凭据需要新增桶版本状态查询、前缀列举、对象读取及版本永久删除权限；工具不会自动修改桶权限。先用 `build.py prune-archives --config ... --dry-run` 只读预览清理范围，再开启上传或正式清理。真实存储验收应使用独立测试前缀，不能对生产前缀进行破坏性测试。
