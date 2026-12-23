# Clash Lite

自研轻量 Clash 客户端，Windows 与 Android 共用同一套界面（支持浅色「云白」、深色「夜蓝」与跟随系统主题），代理内核为本地编译的开源 [mihomo](https://github.com/MetaCubeX/mihomo) v1.19.35。

## 下载

**v0.1.1** 修复了内核首次重启失败后停止重试的问题。Windows 和 Android 共用连接采样结果，后台约每 10 秒更新一次流量统计。升级前请阅读[使用说明](dist/使用说明.md)。

| 平台 | 安装包 | 说明 |
|---|---|---|
| Windows 便携版 (x64) | [ClashLite-Portable.zip](https://github.com/onepilipig/clash-lite/releases/latest/download/ClashLite-Portable.zip) | 完整解压后运行目录中的 ClashLite.exe，后续启动无需重复解压 |
| Windows (x64) | [ClashLite.exe](https://github.com/onepilipig/clash-lite/releases/latest/download/ClashLite.exe) | 单文件绿色版，内置 mihomo 内核与离线 `Country.mmdb`（另支持 `onedir` 极速绿色目录版） |
| Android (arm64-v8a) | [ClashLite-Android.apk](https://github.com/onepilipig/clash-lite/releases/latest/download/ClashLite-Android.apk) | 基于 VpnService（IPv4 + IPv6 TUN），首次开启需授权 VPN |

以上链接始终指向最新 Release，可用 [SHA256SUMS.txt](https://github.com/onepilipig/clash-lite/releases/latest/download/SHA256SUMS.txt) 核对文件。全部版本见 [Releases](https://github.com/onepilipig/clash-lite/releases)。

## 功能特性

- **7 个页面**：概览、节点、订阅、连接、规则、日志、设置
- **订阅管理**：
  - 支持标准 Clash / mihomo YAML、JSON、Base64 订阅及常见节点 URI 列表（`ss` / `trojan` / `vmess` / `vless` / `hysteria2`）
  - 直连下载失败自动回退本地代理拉取，也支持勾选优先走代理
  - 解析 `Subscription-Userinfo` 展示流量进度条与到期时间、编辑备注与链接、按订阅间隔自动更新、`clash://` 协议一键导入
  - 订阅切换/更新/导入失败自动回滚恢复原可用内核；Windows 首次启动自动识别 Clash for Windows 已有订阅
- **节点与模式**：
  - 保留 `GLOBAL` 出口并按配置原始顺序展示策略组，支持规则 / 全局 / 直连模式切换
  - 原生分组并发测速与点击延迟徽标单节点测速、按延迟/名称排序、隐藏超时节点、`proxy-providers` 节点集一键更新、中英文及国旗 Emoji 地区识别
- **连接与规则**：
  - 连接页支持「活动中 / 已关闭历史连接」切换、按流量/时长排序、按流向展示路由链路、展示命中规则 payload 与来源进程
  - 规则页支持规则类型中文显示、按去向筛选计数、极简 7 条规则一键切换、**自定义前置规则**编辑与配置**毫秒级热重载**（`PUT /configs?force=true`）
- **日志与 Geo 数据库**：
  - 内置内核实时日志页（INFO / WARN / ERR 分级过滤、搜索与清空）
  - 支持查看并一键通过本地代理更新 Geo 规则数据库（`geoip.metadb` / `geosite.dat` / `Country.mmdb`）
- **Windows 桌面版**：
  - `pywebview` 无边框窗口（含跨屏 DPI 适配）+ 系统代理（完整 RFC 1918 私有网段绕过、退出自动恢复）+ **TUN 虚拟网卡模式**（含一键提权重启）
  - 动态状态托盘图标（红/灰/绿/紫角标）+ 托盘模式切换子菜单 + 单实例 IPC 自动唤起与 `clash://` 协议关联 + 开机自启 / 启动自动开启系统代理
- **Android 版**：
  - Kotlin `WebView` 非阻塞异步桥接 + SnakeYAML 结构化配置合并 + Edge-to-Edge 安全区适配
  - `VpnService`（IPv4 + IPv6 TUN、标准 `fake-ip-filter`、切网自动 `setUnderlyingNetworks` 防断流）+ **分应用代理**（全部 / 绕过所选 / 仅代理所选）+ **下拉状态栏快捷设置磁贴** + 常驻通知（显示模式与当前节点，可一键断开）

## 目录结构

| 路径 | 说明 |
|---|---|
| `web/` | 双端共用前端（`index.html` / `app.js` / `app.css`；`mock.js` 仅用于浏览器预览） |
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
2. 编译 mihomo（Windows amd64）并放到 `core/win/mihomo.exe`（`Country.mmdb` 默认复用 `android/app/src/main/assets/Country.mmdb`）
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

## 文档

- [使用说明](dist/使用说明.md)
- [功能使用文档](dist/功能使用文档.md)

## 说明

- 代理内核 [mihomo](https://github.com/MetaCubeX/mihomo) 遵循 GPL-3.0 许可。
- 本仓库不包含任何订阅链接、配置文件或密钥数据。
