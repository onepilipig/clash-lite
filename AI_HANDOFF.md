# Clash Lite AI 交接文档

## 接手时先确认

本记录以 Windows v0.1.4 为基线。先运行 `git status -sb`、`git log -3 --oneline` 和 `git tag --sort=-version:refname`，对照 [发布页](https://github.com/onepilipig/clash-lite/releases) 确认实际进度。保留用户的未提交更改。安装与功能说明见 [README](README.md) 和 [功能使用文档](dist/功能使用文档.md)。

| 组件 | 版本与入口 |
|---|---|
| Windows | v0.1.4，版本号在 `windows/paths.py`，入口为 `windows/main.py` |
| Android | 主应用 v0.1.2，arm64-v8a。本次沿用原 APK，共享前端的改动在下次重新构建后生效 |
| 内核 | 内置 mihomo v1.19.35。独立内核包和主程序各自管理版本 |
| Windows 服务 | ClashLiteTun，服务标记 v2。本次未改服务二进制 |

## 保护正在运行的客户端

- Windows 冻结版使用 EXE 旁的 `data/`，开发模式使用仓库根目录的 `data/`。两处都可能有真实配置。运行第二个实例还可能通过 IPC 激活现有实例。
- 日常测试用临时目录和回环端口。不要为测试切换用户的系统代理、TUN、DNS、路由或其他 VPN，不要重启正在使用的内核。实机切换应安排在用户允许的独立测试环境中。
- 不清空或整体打包 `dist/`。其中可能同时放有正在运行的 EXE、导出的 YAML 和私钥。只按文件名清单暂存代码和上传附件。检查 `git diff --cached --name-only`。忽略规则不能保护已跟踪文件。
- 不在提交、日志样例、截图或发布说明中放入订阅地址、控制器密钥、真实节点和个人路径。复现用虚构配置。

## 修改入口和容易回归的行为

- **启动和切换**　`windows/backend.py` 负责订阅、运行配置、热重载和回滚。修改订阅逻辑时覆盖导入失败、更新失败及旧内核恢复。运行配置会重新生成，不要把它当作持久配置。
- **系统代理**　`windows/sysproxy.py` 保存接管前的注册表快照。界面和托盘使用 `system_proxy_active()` 核对实际开关与地址。用户或其他软件切换代理后，退出时不能覆盖对方的地址。
- **TUN**　`windows/tun_service.py` 查询 IPv4 最佳路由和接口属性。开启前遇到虚拟出口会提示冲突。服务模式下由受保护的转发进程接管 TUN，用户内核绑定物理网卡。管理员模式由内核直接接管。服务入口保留在 Go 的 main 函数，移到 init 会导致启动死锁。改服务时递增 revision 并按 README 重建内核。
- **测速**　`windows/backend.py` 对照同一时间戳的分 URL 历史判断 HTTP 响应。批量测速只对失败节点补测。内核可能只返回通用错误，不能据此断定 DNS 失败或目标网站不可用。
- **界面**　`web/app.js` 由两端共用。检查新增桥接字段在旧版 Android 上缺失时的行为。`windows/winframe.py` 使用独立 WinDLL 实例，避免全局修改 pywebview 的 SetWindowPos 参数类型。

## 隔离验证

在 Windows 仓库根目录，准备好 README 中的依赖、内核和离线库后运行以下命令。

```powershell
node --check web/app.js
python -B windows/tools/test_runtime.py
git diff --check
```

v0.1.4 的回归套件共 20 项，使用临时数据、模拟注册表和服务操作。真实内核仅用测试配置与本机 HTTP 站点验证。不要把 `smoke_backend.py` 当成同样隔离的测试，它会操作系统代理。

尚需在独立 Windows 环境验证跨屏拖动、真实双 VPN 冲突和睡眠唤醒。当前出口检查针对开启时的 IPv4 路由，不覆盖所有分段路由，也未实现运行中自动换网卡。Android 真机不在本轮测试范围内。

## 发布流程

1. 同步版本号、README、使用说明和本文件。确认远端 main 和目标标签，避免覆盖已有版本。
2. 用新的空临时目录分别构建两个 Windows 包。下列命令不写入现用 dist。

```powershell
$stage = Join-Path $env:TEMP ("clash-lite-" + [guid]::NewGuid())
python -B -m PyInstaller --workpath "$stage/single" --distpath "$stage/out" build/ClashLite.spec
python -B -m PyInstaller --workpath "$stage/portable" --distpath "$stage/out" build/ClashLite-onedir.spec
```

3. 仅压缩新生成的 ClashLite-Portable 目录，保留顶层目录和 _internal。检查两个 Windows 包均包含内核、界面及离线数据库，排除用户数据。
4. 发布页的 latest 链接依赖以下五个固定文件名。若 Android 未升级，先与上一版 GitHub 附件摘要逐一比对，再复用 APK。为四个二进制包生成 SHA-256 清单。
   - `ClashLite.exe`
   - `ClashLite-Portable.zip`
   - `ClashLite-Android.apk`
   - `ClashLite-Core-v1.19.35.apk`（内核升级时同步更新文件名和文档）
   - `SHA256SUMS.txt`
5. 获得发布授权后推送 main 和指向同一提交的附注标签。先上传到 Release 草稿，核对附件名称、大小和摘要，再公开为正式版。检查 latest、远端标签对应的提交、工作区及用户原有运行状态。
