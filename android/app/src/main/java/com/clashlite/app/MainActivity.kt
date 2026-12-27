package com.clashlite.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.util.Log
import android.view.WindowInsets
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject

class MainActivity : Activity() {
    companion object {
        @Volatile
        private var currentRef = java.lang.ref.WeakReference<MainActivity>(null)
        val current: MainActivity? get() = currentRef.get()
        private const val TAG = "ClashLite"
        private const val REQ_NOTIF = 1003
    }

    private lateinit var web: WebView
    private lateinit var bridge: Bridge
    private var safeTopDp = 0
    private var safeBottomDp = 0
    private val pendingPick = RequestSlot<() -> JSONObject>()
    private val pendingVpn = RequestSlot<Boolean>()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        currentRef = java.lang.ref.WeakReference(this)
        Core.init(applicationContext)

        web = WebView(this)
        web.setBackgroundColor(0xFFF4F6FB.toInt())
        val s = web.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.allowFileAccess = false
        s.allowContentAccess = false
        s.blockNetworkLoads = true
        @Suppress("DEPRECATION")
        s.allowFileAccessFromFileURLs = false
        @Suppress("DEPRECATION")
        s.allowUniversalAccessFromFileURLs = false
        s.textZoom = 100
        s.setSupportZoom(false)
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url.toString()
                // 只允许本地打包页面，防止外部页面获得 AndroidBridge 能力
                return u.substringBefore("#") != "file:///android_asset/web/index.html"
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                applySafeInsetsToWeb()
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onJsConfirm(view: WebView, url: String, message: String, result: android.webkit.JsResult): Boolean {
                if (isFinishing || isDestroyed || url.substringBefore("#") != "file:///android_asset/web/index.html") {
                    result.cancel()
                    return true
                }
                android.app.AlertDialog.Builder(this@MainActivity)
                    .setTitle("Clash Lite")
                    .setMessage(message.take(500))
                    .setNegativeButton("取消") { _, _ -> result.cancel() }
                    .setPositiveButton("确定") { _, _ -> result.confirm() }
                    .setOnCancelListener { result.cancel() }
                    .show()
                return true
            }

            override fun onConsoleMessage(cm: ConsoleMessage): Boolean {
                // Do not copy page content or subscription details to logcat.
                return true
            }
        }
        bridge = Bridge(this)
        web.addJavascriptInterface(bridge, "AndroidBridge")
        web.setOnApplyWindowInsetsListener { v, insets ->
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val sys = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                safeTopDp = (sys.top / density + 0.5f).toInt()
                safeBottomDp = (sys.bottom / density + 0.5f).toInt()
            } else {
                @Suppress("DEPRECATION")
                safeTopDp = (insets.systemWindowInsetTop / density + 0.5f).toInt()
                @Suppress("DEPRECATION")
                safeBottomDp = (insets.systemWindowInsetBottom / density + 0.5f).toInt()
            }
            applySafeInsetsToWeb()
            v.onApplyWindowInsets(insets)
        }
        setContentView(web)
        web.requestApplyInsets()
        web.loadUrl("file:///android_asset/web/index.html#plat=android")

        Thread({
            Core.startup()
            if (savedInstanceState == null && intent?.data == null && current === this) {
                val state = Core.getState()
                if (state.optBoolean("core_running") && !state.optBoolean("system_proxy") &&
                    state.optJSONObject("settings")?.optBoolean("auto_start") == true) Core.setSystemProxy(true)
            }
            handleIncomingIntent(intent)
        }, "clash-startup").start()
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        if (intent != null) {
            Thread({ handleIncomingIntent(intent) }, "clash-scheme").start()
        }
    }

    private fun handleIncomingIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (!data.isHierarchical || !data.scheme.equals("clash", true) ||
            !data.host.equals("install-config", true)) return
        val subUrl = data.getQueryParameter("url")?.trim() ?: return
        val subName = data.getQueryParameter("name").orEmpty().take(64)
        val site = runCatching { java.net.URI(subUrl) }.getOrNull() ?: return
        if (site.scheme?.lowercase() !in listOf("http", "https") || site.host.isNullOrBlank() ||
            site.userInfo != null) return
        runOnUiThread {
            if (isDestroyed || isFinishing) return@runOnUiThread
            android.app.AlertDialog.Builder(this)
                .setTitle("导入外部订阅？")
                .setMessage("来源 ${site.scheme}://${site.host}\n请确认你信任该来源。导入可能切换当前代理。")
                .setNegativeButton("取消", null)
                .setPositiveButton("导入") { _, _ ->
                    Thread({
                        val result = Core.importProfileUrl(subUrl, subName)
                        runOnUiThread {
                            if (!isDestroyed && !isFinishing) {
                                val msg = if (result.optBoolean("ok")) "订阅已导入" else "导入失败，请检查订阅"
                                android.widget.Toast.makeText(this, msg, android.widget.Toast.LENGTH_SHORT).show()
                            }
                        }
                    }, "clash-import").start()
                }.show()
        }
    }

    override fun onResume() {
        super.onResume()
        Core.setUiVisible(true)
    }

    override fun onPause() {
        super.onPause()
        Core.setUiVisible(false)
    }

    override fun onDestroy() {
        if (current === this) currentRef.clear()
        documents.close()
        pendingPick.close()
        pendingVpn.close()
        if (::web.isInitialized) {
            web.removeJavascriptInterface("AndroidBridge")
            if (::bridge.isInitialized) bridge.close()
            web.stopLoading()
            (web.parent as? android.view.ViewGroup)?.removeView(web)
            web.destroy()
        }
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        web.evaluateJavascript("window.mobileBack ? window.mobileBack() : false") {
            if (it != "true" && !isDestroyed) moveTaskToBack(true)
        }
    }

    private fun applySafeInsetsToWeb() {
        if (isDestroyed || !::web.isInitialized) return
        val top = safeTopDp
        val bot = safeBottomDp
        runOnUiThread {
            if (!isDestroyed && ::web.isInitialized) {
                web.evaluateJavascript(
                    "document.documentElement.style.setProperty('--safe-top','${top}px');" +
                        "document.documentElement.style.setProperty('--safe-bottom','${bot}px');",
                    null
                )
            }
        }
    }

    /** 将异步桥接结果投递回 WebView 主线程。 */
    fun deliverBridgeResult(reqId: String, jsonPayload: String) {
        val idLit = JSONObject.quote(reqId)
        val bodyLit = JSONObject.quote(jsonPayload)
        runOnUiThread {
            if (!isDestroyed && ::web.isInitialized) {
                web.evaluateJavascript(
                    "window.__onAndroidResult && window.__onAndroidResult($idLit, $bodyLit);",
                    null
                )
            }
        }
    }

    // ---------------- VPN ----------------

    /** 在桥接线程中调用：必要时弹 VPN 授权框，然后启动服务。返回是否已发出启动请求。 */
    fun requestVpnStart(): Boolean {
        val prep: Intent? = VpnService.prepare(this)
        if (prep != null) {
            val code = pendingVpn.begin() ?: return false
            runOnUiThread {
                if (!pendingVpn.active(code)) return@runOnUiThread
                try {
                    @Suppress("DEPRECATION")
                    startActivityForResult(prep, code)
                } catch (_: Exception) {
                    pendingVpn.complete(code, false)
                }
            }
            if (pendingVpn.await(code, 120) != true) return false
        }
        if (current !== this) return false
        runOnUiThread { requestNotificationPermission() }
        return try {
            val svc = Intent(this, ClashVpnService::class.java).setAction(ClashVpnService.ACTION_START)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc)
            } else {
                startService(svc)
            }
            true
        } catch (e: Exception) {
            Log.e(TAG, "启动 VPN 服务失败: ${e.message}")
            false
        }
    }

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            try {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIF)
            } catch (e: Exception) {
                Log.w(TAG, "请求通知权限失败: ${e.message}")
            }
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_NOTIF && grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            // 授权前已 startForeground 的通知不会自动出现，让运行中的服务重发一次
            try {
                startService(Intent(this, ClashVpnService::class.java).setAction(ClashVpnService.ACTION_REFRESH))
            } catch (e: Exception) {
                Log.w(TAG, "刷新 VPN 通知失败: ${e.message}")
            }
        }
    }

    fun stopVpn() {
        Core.stopVpnDirect()
    }

    // ---------------- profile file picker ----------------

    fun pickProfileFileBlocking(): JSONObject {
        val code = pendingPick.begin()
            ?: return JSONObject().put("ok", false).put("error", "已有文件选择窗口或界面已关闭")
        runOnUiThread {
            if (!pendingPick.active(code)) return@runOnUiThread
            try {
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                @Suppress("DEPRECATION")
                startActivityForResult(intent, code)
            } catch (_: Exception) {
                pendingPick.complete(code) { JSONObject().put("ok", false).put("error", "无法打开文件选择器") }
            }
        }
        val applyResult = pendingPick.await(code, 180)
            ?: return JSONObject().put("ok", false).put("error", "选择文件超时或界面已关闭")
        if (current !== this) return JSONObject().put("canceled", true)
        return applyResult()
    }

    private val documents = RequestSlot<Intent>()

    fun paste(): JSONObject {
        if (!hasWindowFocus()) return JSONObject().put("ok",false).put("error","请在前台操作")
        val clip = getSystemService(android.content.ClipboardManager::class.java).primaryClip
        val raw = clip?.getItemAt(0)?.text?.toString().orEmpty().trim()
        require(raw.length <= 524288)
        return JSONObject().put("text",raw)
    }

    fun openPage(name: String): JSONObject {
        val path = when(name) {
            "repo" -> ""
            "releases" -> "/releases/latest"
            "license" -> "/blob/main/LICENSE"
            else -> return JSONObject().put("ok",false)
        }
        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/onepilipig/clash-lite" + path)))
        return JSONObject().put("ok",true)
    }

    fun document(action: String, pass: String): JSONObject {
        val intent = when (action) {
            "scan" -> Intent(this,QrActivity::class.java)
            "restore", "quota" -> Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            "backup","logs" -> Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(if (action=="logs") "text/plain" else "application/octet-stream")
                .putExtra(Intent.EXTRA_TITLE, if (action=="logs") "ClashLite-log.txt" else "ClashLite.clb")
            else -> return JSONObject().put("ok",false)
        }
        val code = documents.begin() ?: return JSONObject().put("ok",false).put("error","已有待完成的操作")
        runOnUiThread {
            if (documents.active(code)) try {
                @Suppress("DEPRECATION")
                startActivityForResult(intent,code)
            } catch (_: Exception) { documents.complete(code,Intent()) }
        }
        val result = documents.await(code,160)
        val cancel = JSONObject().put("canceled",true)
        if (result == null || current !== this) return cancel
        if (action == "scan") return result.getStringExtra("qr")?.let { JSONObject().put("text",it) } ?: cancel
        val uri = result.data ?: return cancel
        require(uri.scheme == "content")
        return try {
            if (action == "quota") {
                val data = contentResolver.openInputStream(uri)!!.use { Core.readLimited(it, 4096) }
                val q = JSONObject(String(data, Charsets.UTF_8))
                val fields = JSONObject()
                for (key in listOf("used","limit","warning_at","updated","month")) fields.put(key, q.get(key))
                JSONObject().put("quota", fields)
            } else if (action == "restore") {
                val input = contentResolver.openInputStream(uri)!!.use { Core.readLimited(it,LocalBackup.LIMIT) }
                Core.restoreContent(LocalBackup.transform(input,pass,false))
            } else {
                val data = if (action=="backup") LocalBackup.transform(Core.backupContent(),pass,true)
                    else {
                        val lines = Core.getLogs(300).getJSONArray("lines")
                        (0 until lines.length()).joinToString("\n") { privateLog(lines.getString(it)) }.toByteArray()
                    }
                contentResolver.openOutputStream(uri,"wt")!!.use { it.write(data) }
                JSONObject().put("ok",true)
            }
        } catch (_: Exception) {
            JSONObject().put("ok",false).put("error",when(action) {
                "quota" -> "无法读取流量记录，请选择有效的 quota.json"
                "restore" -> "无法恢复，请检查文件和密码"
                else -> "写入失败，请检查空间、订阅和权限"
            })
        }
    }

    private fun queryDisplayName(uri: Uri): String {
        try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val n = c.getString(0)
                    if (!n.isNullOrBlank()) return n
                }
            }
        } catch (_: Exception) {
        }
        return uri.lastPathSegment ?: "本地配置"
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (documents.active(requestCode)) {
            documents.complete(requestCode, if (resultCode==RESULT_OK && data!=null) data else Intent())
            return
        }
        if (pendingVpn.complete(requestCode, resultCode == RESULT_OK)) return
        if (pendingPick.active(requestCode)) {
            if (resultCode != RESULT_OK || data?.data == null) {
                pendingPick.complete(requestCode) { JSONObject().put("canceled", true) }
                return
            }
            val uri = data.data!!
            Thread({
                try {
                    val name = queryDisplayName(uri)
                    val bytes = contentResolver.openInputStream(uri)?.use { Core.readLimited(it, 8 * 1024 * 1024) }
                        ?: throw RuntimeException("无法读取文件")
                    if (bytes.size > 8 * 1024 * 1024) throw RuntimeException("文件过大（超过 8MB）")
                    pendingPick.complete(requestCode) {
                        Core.importProfileText(name, String(bytes, Charsets.UTF_8))
                    }
                } catch (_: Exception) {
                    pendingPick.complete(requestCode) { JSONObject().put("ok", false).put("error", "文件读取失败，请检查权限和大小（最多 8 MB）") }
                }
            }, "clash-pick").start()
        }
    }
}
