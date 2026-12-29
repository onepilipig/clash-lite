# Clash Lite AI 交接文档

## 接手时先确认

本记录以 Windows v1.2.2 和 Android v1.1.5 为基线。先运行 `git status -sb`、`git log -3 --oneline` 和 `git tag --sort=-version:refname`，对照 [发布页](https://github.com/onepilipig/clash-lite/releases) 确认实际进度。保留用户的未提交更改。安装与功能说明见 [README](README.md) 和 [功能使用文档](dist/功能使用文档.md)。

| 组件 | 版本与入口 |
|---|---|
| Windows | v1.2.2，版本号在 `windows/paths.py`，入口为 `windows/main.py` |
| Android | 主应用 v1.1.5，版本码 12，arm64-v8a。沿用历史 Android Debug 签名，独立内核 v1.19.35 |
| 内核 | 内置 mihomo v1.19.35。独立内核包和主程序各自管理版本 |
| Windows 服务 | ClashLiteTun，服务标记 v4。补齐 `fake-ip-filter`、`store-fake-ip` 与 `mtu: 1500`，应用绕过名单依赖新版服务，内核已移除本机编译路径 |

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
- **界面**　`web/app.js` 仅供 Windows 使用。检查新增桥接字段在旧版 Android 上缺失时的行为。`windows/winframe.py` 使用独立 WinDLL 实例，避免全局修改 pywebview 的 SetWindowPos 参数类型。

## v1.0.0 节点月用量

- Windows 的 `_node_quota` 从本机用户目录读取可选文件，按当前节点名匹配，仅将校验过的数字和月份交给 `get_state`。字段、单位、路径与示例见[节点月用量](dist/使用说明.md#节点月用量)。不要把统计工具的 SSH 配置、密钥、运行缓存或真实节点信息放进仓库或安装包。
- `web/app.js` 的 `renderNodeQuota` 在概览更新进度条和时间。测试无数据、同名匹配、直连、达到阈值、跨 UTC 月及超过 90 分钟未更新。不同订阅若节点重名，可能显示同一份统计。Android 不读取 Windows 用量缓存。两端均可回退显示订阅提供方的用量。
- Windows 客户端只读缓存。统计、预警通知、超额停用及每月恢复由外部工具负责。缓存缺失时先检查写入程序和文件时间，不要重启代理或修改系统网络。
- 发布前检查 Git 跟踪、暂存和包内文件，使用相对路径和虚构测试数据。截图也要检查。不要在日志输出检测到的凭据或将用户运行目录用作构建输出。

## 双端回归记录

- 手机界面独立维护在 android/app/src/main/assets/web，禁止用桌面 web 覆盖。侧栏打开子页后，标题返回和系统返回均应回到侧栏。
- 外部订阅须确认后再导入。两端限制下载重定向和额外监听配置，拒绝编辑时保留原订阅。Android 的 WebView 只载入打包页面，VPN 授权和文件选择仍需设备验证。
- Android 主应用用 `gradlew.bat :app:assembleDebug :app:lintDebug`。用于独立内核包的禁用 Kotlin 标准库参数不可用于主程序。使用 JVM 单独编译运行 RuntimePolicy.kt、LocalBackup.kt 和 tools/RuntimePolicyTest.kt，默认 Gradle 单测任务没有测试源。
- 订阅更新写入前复核来源地址，换链接时清除原用量和更新间隔。Android 仅代理所选时须至少一个有效应用，授权与选文件的超时回调不得影响下一次请求。
- 已安装 Chrome 和 playwright-core 时运行 `node tests/ui.cjs`，用模拟桥接验证 320、360、390、890、1120 像素宽度下的七个页面。真机待测项包括 VPN 授权取消、锁屏唤醒、快速设置磁贴、分应用策略和多网络切换。
- 双端同步发布时重新构建两端，Go 内核使用 `-trimpath -buildvcs=false`。核对 Android 主应用及独立内核与上版签名一致，重新扫描包内容并生成校验文件。

## 隔离验证

在 Windows 仓库根目录，准备好 README 中的依赖、内核和离线库后运行以下命令。

```powershell
node --check web/app.js
python -B windows/tools/test_runtime.py
git diff --check
```

v1.0.0 的回归套件共 26 项，使用临时数据、模拟注册表和服务操作。真实内核仅用测试配置与本机 HTTP 站点验证。不要把 `smoke_backend.py` 当成同样隔离的测试，它会操作系统代理。

尚需在独立 Windows 环境验证跨屏拖动、真实双 VPN 冲突和睡眠唤醒。当前出口检查针对开启时的 IPv4 路由，不覆盖所有分段路由，也未实现运行中自动换网卡。Android 真机不在本轮测试范围内。

## Windows v1.2.2 与 Android v1.1.5 联合发布

- Windows 服务仍为 v4。保留唤醒事件，TUN 转发重启失败后限时恢复，最长 90 秒。恢复期间提示可能直连，服务持续停止时回退。开启 TUN 时关闭系统代理失败则回滚，崩溃恢复时尊重外部代理设置。
- Windows 52 项隔离测试和 6 组界面回归通过。真实睡眠、换网和服务升级仍须独立环境验证。
- Android 兼容规则在宽泛的 cn 直连前补充 googleapis.cn，保留自定义规则与显式例外。更新检查从最近 20 条发布记录中筛选正式版主应用附件。JVM、模拟发布响应、9 组界面、回环分流和 Release 构建通过。真机 Play 下载和隔夜待机仍需验证。
- 本次沿用 Android 标签 v1.1.5，兼顾旧版安卓更新判断。第 4 步两条命令均追加 --android-release，Windows 文件名保留 v1.2.2。

## Windows v1.2.1（TUN 稳定性修复，未打 GitHub Release 标签）

- 服务模式 `ClashLiteTun` 升级至 v4（`relayConfig` 补齐 `fake-ip-filter`、`profile.store-fake-ip: true` 与 `tun.mtu: 1500`），管理员模式 TUN 同步设置 `mtu: 1500`。
- TUN 与系统代理严格互斥（开机自动系统代理跳过 TUN、开启 TUN 自动关闭系统代理、TUN 运行时禁止再开系统代理并禁用托盘菜单项），根治跨进程 Fake-IP 黑洞。
- 服务模式用户态默认 DNS 改用国内 `default-nameserver` + 阿里/腾讯 DoH；内核崩溃连续失败第 2 次即临时释放系统代理并在恢复后还原；休眠唤醒或换网后同步重启 `relay.exe`；新增默认开启的「屏蔽 QUIC (UDP 443)」开关并让分流查询跳过该规则。
- 44 项隔离测试（`windows/tools/test_runtime.py`）、`node --check` 与隔离构建单文件/便携包 `--self-check` 通过。暂未推新标签（若需单独发布 Windows GitHub Release，注意先评估 Android `checkApp` 标签比较逻辑）。

## Windows v1.2.0 与 Android v1.1.4 联合发布

- Windows 详见 [维护说明](windows/README.md)。39 项隔离测试、界面回归与两个包的离线自检通过。保留现有 data，实机 TUN 升级和双 VPN 换网需另测。
- Android 详见 [维护说明](android/README.md)。已验证规则与模式切换、代理组就绪、检测失败恢复以及重启读取设置。九组视口、JVM 测试和独立 x86_64 模拟器通过，真机隔夜和 Play 下载仍需验证。发布包仅含 ARM64。
- 本次将两个平台的真实版本号保留在文件名中。Android 的 checkApp 直接比较最新发布标签，因此标签和校验清单跟随 Android v1.1.4。执行第 4 步的两条命令时均追加 --android-release。后续如单独更新 Windows，先考虑 Android 的更新提示。

## Android v1.1.3 回归与发布

- 详见 [Android 维护说明](android/README.md)。设置和分流规则均提供国内应用快捷绕过，默认关闭。RuntimePolicy.kt 按安装包名精确匹配，名单与手动设置分开。仅代理模式取差集，禁止空列表。检查应用范围改变后的 VPN 重建、失败回滚和清除恢复。首页区分本机累计、服务器快照和订阅用量。
- 本次通过九组视口的 mobile.cjs、JVM 策略与备份测试、assembleRelease 和 lintRelease。Lint 有目标 API、编译 SDK 和 ChromeOS ABI 三条提示。重建 APK 与手机测试包解压内容逐项相同，发布使用原签名测试包。
- 前轮隔离模拟器通过替代应用验证 UID 排除和恢复。编译高负载时出现无响应，单独复测未复现。用户反馈手机抖音恢复正常。扫码、换网、异常重连和不同厂商系统仍需持续真机覆盖。
- 仅更新安卓时，发布目录使用新 Android 主包、已按 GitHub 摘要验证的原 Windows 和独立内核包。第 4 步两条命令均追加 `--android-release`，标签和校验文件跟随 Android，Windows 文件名保留实际版本。保留原名兼容附件，禁止改动运行目录。

## 发布流程

1. 同步版本号、README、使用说明和本文件。确认远端 main 和目标标签，避免覆盖已有版本。
2. 用新的空临时目录分别构建两个 Windows 包。下列命令不写入现用 dist。

```powershell
$stage = Join-Path $env:TEMP ("clash-lite-" + [guid]::NewGuid())
python -B -m PyInstaller --workpath "$stage/single" --distpath "$stage/out" build/ClashLite.spec
python -B -m PyInstaller --workpath "$stage/portable" --distpath "$stage/out" build/ClashLite-onedir.spec
```

3. 仅压缩新生成的 ClashLite-Portable 目录，保留顶层目录和 _internal。检查两个 Windows 包均包含内核、界面及离线数据库，排除用户数据。
4. 下载文件名必须包含版本号。将新构建的 `ClashLite.exe`、`ClashLite-Portable.zip`、`ClashLite-Android.apk` 和 `ClashLite-Core-vX.Y.Z.apk` 放入同一个隔离目录。独立内核使用实际内核版本。运行以下命令生成带版本号的副本、校验清单和 README 下载表，再执行只读校验。

```powershell
python -B tools/release_files.py "$stage/out" --write
python -B tools/release_files.py "$stage/out"
```

5. 将 README 和使用说明中的版本更新一并提交。单文件版、便携 ZIP 和 Android 主应用使用客户端版本，ZIP 内的 ClashLite.exe 保留原名。发布附件采用脚本列出的五个文件，链接固定到对应发布标签。保留旧版无版本号下载入口时，同时提供同内容的原名副本和对应校验清单。
6. 获得发布授权后推送 main 和指向同一提交的附注标签。先上传到 Release 草稿，核对附件名称、大小和摘要，再公开为正式版。检查 latest、远端标签对应的提交、工作区及用户原有运行状态。

发布后逐一访问 README 下载链接，核对附件名称、大小和 GitHub 返回的 SHA-256，确保与本地文件一致。
