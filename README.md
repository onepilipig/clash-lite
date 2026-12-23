# Clash Lite

自研轻量 Clash 客户端，Windows 与 Android 共用同一套界面（「云白」风格），代理内核为本地编译的开源 [mihomo](https://github.com/MetaCubeX/mihomo) v1.19.35。

## 下载

| 平台 | 安装包 | 说明 |
|---|---|---|
| Windows (x64) | [ClashLite.exe](https://github.com/onepilipig/clash-lite/releases/latest/download/ClashLite.exe) | 单文件绿色版，内置 mihomo 内核 |
| Android (arm64-v8a) | [ClashLite-Android.apk](https://github.com/onepilipig/clash-lite/releases/latest/download/ClashLite-Android.apk) | 基于 VpnService，首次开启需授权 VPN |

以上链接始终指向最新 Release（当前为 [v0.1.0](https://github.com/onepilipig/clash-lite/releases/tag/v0.1.0)），全部版本见 [Releases](https://github.com/onepilipig/clash-lite/releases)。

## 功能特性

- 6 个页面：概览、节点、订阅、连接、规则、设置
- 订阅管理：链接导入 / 本地 `.yaml` 导入、更新、备注、多订阅切换、每 24 小时自动更新；Windows 首次启动自动识别 Clash for Windows 已有订阅
- 节点测速、分组切换、规则 / 全局 / 直连模式切换
- 连接查看与一键关闭、规则查看与搜索（规则类型中文显示、按去向筛选与计数）
- 极简规则：一键忽略订阅自带的数百条分流规则，仅保留内网 / 国内直连，其余流量走代理
- Windows：`pywebview` 桌面壳 + 系统代理（退出自动恢复）+ 托盘最小化 + 开机自启
- Android：Kotlin `WebView` + `VpnService`（TUN 接管全局流量，DNS fake-ip）+ 前台服务常驻通知（可一键断开）

## 目录结构

| 路径 | 说明 |
|---|---|
| `web/` | 双端共用前端（`index.html` / `app.js` / `app.css`；`mock.js` 仅用于浏览器预览） |
| `windows/` | Windows 后端（界面容器、内核管理、系统代理、托盘） |
| `android/` | Android 工程（Kotlin + JNI + VpnService，`native/clashdup.c` 为 TUN fd 转发） |
| `build/` | PyInstaller 打包配置（`ClashLite.spec`） |
| `assets/` | 应用图标 |
| `dist/` | 使用文档（exe / apk 为发布二进制，不纳入版本库） |
| `mockups/` | 界面设计稿 |

第三方内核源码（`core-build/`）、Go 工具链（`toolchain/`）、内核二进制（`core/`、`android/app/src/main/jniLibs/`）、PyInstaller 中间产物（`build/work/`）及本地运行数据（`data/`）均不提交，见 `.gitignore`。

## 构建

### Windows（`ClashLite.exe`）

1. 准备 Python 3 环境：`pip install -r windows/requirements.txt`
2. 编译 mihomo（Windows amd64）并放到 `core/win/mihomo.exe`
3. 打包：
   ```
   python -m PyInstaller --noconfirm --workpath build/work --distpath dist build/ClashLite.spec
   ```

### Android（`ClashLite-Android.apk`，arm64-v8a）

1. JDK 17 + Android SDK（compileSdk 35、minSdk 24、targetSdk 34）+ NDK
2. 编译 mihomo 动态库（`-tags "with_gvisor cmfa"`、`GOOS=android GOARCH=arm64`）放至 `android/app/src/main/jniLibs/arm64-v8a/libmihomo.so`
3. 用 NDK 编译 `android/native/clashdup.c` 为 `android/app/src/main/jniLibs/arm64-v8a/libclashdup.so`
4. 构建：
   ```
   cd android && ./gradlew assembleRelease
   ```

## 文档

- [使用说明](dist/使用说明.md)
- [功能使用文档](dist/功能使用文档.md)

## 说明

- 代理内核 [mihomo](https://github.com/MetaCubeX/mihomo) 遵循 GPL-3.0 许可。
- 本仓库不包含任何订阅链接、配置文件或密钥数据。
