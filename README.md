# Clash Lite

自研轻量 Clash 客户端，Windows 与 Android 分别适配桌面和手机界面（支持浅色「云白」、深色「夜蓝」与跟随系统主题），代理内核为本地编译的开源 [mihomo](https://github.com/MetaCubeX/mihomo) v1.19.35。

## Windows v1.2.2 和 Android v1.1.5

修复同网卡唤醒时 TUN 转发未重启、系统代理关闭失败时 TUN 仍提示成功、内核恢复覆盖外部代理设置的问题。详见 [Windows 说明](windows/README.md)。TUN 转发恢复期间流量可能直连，界面会显示提示。

Android 的 Google Play 下载兼容功能会在宽泛的 .cn 直连规则前处理 googleapis.cn，保留自定义规则优先级。检查更新按 Android 主包版本判断。

### 双端功能

Windows 新增按进程绕过、分流查询、网络诊断和加密备份，改进全局出口选择与日志隐私保护。详见 [Windows 说明](windows/README.md)。

Android 新增外网检测、连续失败自动恢复与 Google Play 下载兼容设置，改进模式切换和重启后的设置恢复。

手机首页可以连接、切换模式、测速和查看流量。点击左上角菜单管理节点、订阅和分流规则。在「设置 → 国内常用应用绕过」中可只添加抖音，也可选择多个应用。默认关闭。开启后所选应用即使在全局模式下也绕过 VPN，更改时手机 VPN 可能短暂重连。详见 [Android 说明](android/README.md)。

外部订阅链接需要确认来源，批量关闭连接、删除订阅和开放局域网访问会提示确认。订阅提供方返回的用量可在概览查看。

### Windows 节点额度

概览页的实时流量卡片可显示当前节点距停用线的剩余额度、本月收发合计、预警线和上次同步时间。数据来自可选的[本地用量文件](dist/使用说明.md#节点月用量)。没有配套统计程序时，原有流量图照常显示。客户端不连接服务器后台，也不会自行停用节点。

## Windows v0.1.4 更新

- 开启 TUN 前检查 Windows 当前 IPv4 出口。出口为虚拟网卡时提示冲突，保留其他客户端的网络设置。启动时若 TUN 失败，本次不会自动接管系统代理。
- 概览、设置与托盘依据 Windows 实际代理地址和开关显示 Clash Lite 的接管状态。
- 单节点和批量测速校验测速站响应，失败节点尝试备用地址。修复窗口拖动时的 Win32 参数冲突。
- Git 默认忽略 `dist` 下的 YAML 配置。分享文件前请另行检查私钥和订阅地址。

在项目根目录运行 `python -B windows/tools/test_runtime.py`。测试使用临时数据、回环端口和模拟的系统代理与服务操作。

## 下载

**Windows v1.2.2** 启动时自动检查已安装的 TUN 服务。服务有新版时，确认一次管理员授权即可[原地升级](dist/使用说明.md#更新已安装的-windows-服务)，无需卸载重装。本次联合发布使用安卓版本标签 v1.1.5，下载时请按平台选择对应文件。Android 沿用旧版 Android Debug 签名，以支持覆盖安装。

<!-- downloads:start -->

| 平台 | 版本号 | 安装包 | 说明 |
|---|---|---|---|
| Windows 单文件版 (x64) | **v1.2.2** | [ClashLite-v1.2.2.exe](https://github.com/onepilipig/clash-lite/releases/download/v1.1.5/ClashLite-v1.2.2.exe) | 直接运行，升级时保留 data 目录 |
| Windows 便携版 (x64) | **v1.2.2** | [ClashLite-Portable-v1.2.2.zip](https://github.com/onepilipig/clash-lite/releases/download/v1.1.5/ClashLite-Portable-v1.2.2.zip) | 完整解压后运行目录中的 ClashLite.exe |
| Android 主应用 (ARM64) | **v1.1.5** | [ClashLite-Android-v1.1.5.apk](https://github.com/onepilipig/clash-lite/releases/download/v1.1.5/ClashLite-Android-v1.1.5.apk) | 手机安装此包即可，已内置内核 |
| Android 独立内核 (ARM64) | **v1.19.35** | [ClashLite-Core-v1.19.35.apk](https://github.com/onepilipig/clash-lite/releases/download/v1.1.5/ClashLite-Core-v1.19.35.apk) | 可选，同版本无需重复安装 |

[SHA-256 校验清单](https://github.com/onepilipig/clash-lite/releases/download/v1.1.5/SHA256SUMS-v1.1.5.txt) · [全部版本](https://github.com/onepilipig/clash-lite/releases)

<!-- downloads:end -->

## 功能特性

- **7 个页面**：概览、节点、订阅、连接、规则、日志、设置
- **订阅管理**：
  - 支持标准 Clash / mihomo YAML、JSON、Base64 订阅及常见节点 URI 列表（`ss` / `trojan` / `vmess` / `vless` / `hysteria2`）
  - 直连下载失败自动回退本地代理拉取，也支持勾选优先走代理
  - 解析 `Subscription-Userinfo` 展示流量进度条与到期时间、编辑备注与链接、按订阅间隔自动更新、`clash://` 协议一键导入
  - 订阅切换/更新/导入失败自动回滚恢复原可用内核；Windows 首次启动自动识别 Clash for Windows 已有订阅
- **节点与模式**：
  - 保留 `GLOBAL` 出口并按配置原始顺序展示策略组，支持规则 / 全局 / 直连模式切换
  - 原生分组并发测速与点击延迟徽标单节点测速、按延迟/名称排序、隐藏测速失败的节点、`proxy-providers` 节点集一键更新、中英文及国旗 Emoji 地区识别
- **连接与规则**：
  - 连接页支持「活动中 / 已关闭历史连接」切换、按流量/时长排序、按流向展示路由链路、展示命中规则 payload 与来源进程
  - 规则页支持规则类型中文显示、按去向筛选计数、极简 7 条规则一键切换、**自定义前置规则**编辑与配置**毫秒级热重载**（`PUT /configs?force=true`）
- **日志与 Geo 数据库**：
  - 内置内核实时日志页（INFO / WARN / ERR 分级过滤、搜索与清空）
  - 支持查看并一键通过本地代理更新 Geo 规则数据库（`geoip.metadb` / `geosite.dat` / `Country.mmdb`）
- **Windows 桌面版**：
  - `pywebview` 无边框窗口（含跨屏 DPI 适配）+ 系统代理（完整 RFC 1918 私有网段绕过、退出自动恢复）+ **TUN 虚拟网卡模式**（支持安装服务或提权重启）
  - 动态状态托盘图标（红/灰/绿/紫角标）+ 托盘模式切换子菜单 + 单实例 IPC 自动唤起与 `clash://` 协议关联 + 开机自启 / 启动自动开启系统代理
- **Android 版**：
  - Kotlin `WebView` 非阻塞异步桥接 + SnakeYAML 结构化配置合并 + Edge-to-Edge 安全区适配
  - `VpnService`（IPv4 + IPv6 TUN、标准 `fake-ip-filter`、切网自动 `setUnderlyingNetworks` 防断流）+ **分应用代理**（全部 / 绕过所选 / 仅代理所选）+ **下拉状态栏快捷设置磁贴** + 常驻通知（显示模式与当前节点，可一键断开）

## 目录结构

| 路径 | 说明 |
|---|---|
| `web/` | Windows 前端，Android 独立维护在 android/app/src/main/assets/web（`index.html` / `app.js` / `app.css`；`mock.js` 仅用于浏览器预览） |
| `windows/` | Windows 后端（界面容器、内核管理、系统代理、托盘、单实例 IPC） |
| `android/` | Android 工程（Kotlin + SnakeYAML + JNI + VpnService + TileService，`native/clashdup.c` 为 TUN fd 转发） |
| `build/` | PyInstaller 打包配置（`ClashLite.spec` 单文件版、`ClashLite-onedir.spec` 极速绿色目录版） |
| `assets/` | 应用图标 |
| `dist/` | 使用文档（exe / apk / 绿色目录为发布产物，不纳入版本库） |
| `mockups/` | 界面设计稿 |

第三方内核源码（`core-build/`）、Go 工具链（`toolchain/`）、内核二进制（`core/`、`android/app/src/main/jniLibs/`）、签名密钥（`android/keystore.properties`、`*.jks`）、PyInstaller 中间产物（`build/work*`）及本地运行数据（`data/`）均不提交，见 `.gitignore`。

## 构建

### Windows（`ClashLite.exe` / `ClashLite-Portable`）

1. 准备 Python 3 环境：`pip install -r windows/requirements.txt`
2. 准备 Go 和 mihomo 源码，执行 `windows/service/build.ps1 -Source <mihomo源码目录> -Version v1.19.35`。脚本通过 Go overlay 加入按需启动的 Windows TUN 服务并生成 `core/win/mihomo.exe`，不会改动上游源码。直接放入原版 mihomo 不包含服务安装入口。离线数据库默认复用 Android 资源。
3. 打包单文件版：
   ```
   python -m PyInstaller --noconfirm --workpath build/work --distpath dist build/ClashLite.spec
   ```
4. 或打包极速绿色目录版（免解压，冷启动更快）：
   ```
   python -m PyInstaller --noconfirm --workpath build/work-onedir --distpath dist build/ClashLite-onedir.spec
   ```

### Android（`ClashLite-Android.apk`，arm64-v8a）

1. JDK 17 + Android SDK（compileSdk 35、minSdk 24、targetSdk 34）+ NDK
2. 编译 mihomo 动态库（`-tags "with_gvisor cmfa"`、`GOOS=android GOARCH=arm64`）放至 `android/app/src/main/jniLibs/arm64-v8a/libmihomo.so`
3. 用 NDK 编译 `android/native/clashdup.c` 为 `android/app/src/main/jniLibs/arm64-v8a/libclashdup.so`
4. 如需正式版独立签名，参考 `android/keystore.properties.example` 创建 `android/keystore.properties`（不提交入库；未配置时默认使用 debug 签名）
5. 构建：
   ```
   cd android && ./gradlew assembleRelease
   ```

### Windows 服务模式（客户端 v0.1.2 起）

普通用户在「设置 → 代理 → Windows 服务模式」点击「安装服务」并通过一次 UAC 授权。安装器将固定的内置程序复制到 Program Files 的 ClashLiteTun 目录，注册手动启动的服务，只向安装账户授予查询和启停权限。服务运行固定 TUN 转发配置，不接受自定义程序路径或订阅。流量经回环 SOCKS5 交给用户态内核分流。关闭 TUN 后服务退出，无需常驻。

启动时仅升级已安装且版本较低的服务。确认一次 UAC 后原地更新，保留服务注册和权限。可在设置里查看版本并重试。发布服务改动时递增 `windows/service/clashlite_windows.go` 中的 `ClashLiteTun/revision=N;` 标记，重新构建内置内核。无标记的旧服务按 v1 处理。

Windows 服务入口在 Go 的 `main()` 中执行。不要把 `svc.Run` 移入 `init()`，否则 Windows 服务回调会等待包初始化完成，服务无法进入运行状态。独立更新 mihomo 不会替换已安装的服务组件。

### 独立更新 mihomo（客户端 v0.1.2 起）

进入「设置 → 内核与外观 → 内核更新」。Windows 直接检查上游稳定版。Android 使用同签名的独立内核 APK，用户安装后在设置里切换，主应用无需重新打包。两端均保留内置版本。

Android 维护者可单独构建内核包。准备好带 `with_gvisor,cmfa` 标签的 Android ARM64 内核，将其放到独立目录的 `arm64-v8a/libmihomo.so`，内核的 `-v` 输出须与包版本一致。以下命令在 `android/` 目录运行，将路径和版本替换为实际值。省略 `coreLibDir` 时使用主应用的 jniLibs。

```powershell
.\gradlew.bat :app:assembleRelease -PcoreOnly '-PcoreVersion=1.19.35' '-PcoreLibDir=D:\build\mihomo' '-Pkotlin.stdlib.default.dependency=false'
```

沿用主应用签名，将 `app/build/coreOnly/outputs/apk/release/app-release.apk` 重命名为 `ClashLite-Core-v1.19.35.apk`（匹配实际版本），作为本仓库正式 Release 的附件上传即可。可以单独发布内核版本。主应用会检查最近 10 个发布条目，跳过草稿和预发布。升级内置内核时同步调整 `windows/core_update.py` 和 `CorePack.kt` 的 `BUNDLED` 常量。

## 文档

- [AI 交接文档](AI_HANDOFF.md)（开发入口、隔离测试与发布检查）

- [使用说明](dist/使用说明.md)
- [功能使用文档](dist/功能使用文档.md)

## 说明

- 代理内核 [mihomo](https://github.com/MetaCubeX/mihomo) 遵循 GPL-3.0 许可。
- 本仓库不包含任何订阅链接、配置文件或密钥数据。
