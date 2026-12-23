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
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class MainActivity : Activity() {
    companion object {
        @Volatile
        var current: MainActivity? = null
            private set
        private const val TAG = "ClashLite"
        private const val REQ_VPN = 1001
        private const val REQ_PICK = 1002
        private const val REQ_NOTIF = 1003
    }

    private lateinit var web: WebView
    private val pickLock = Any()
    @Volatile
    private var pendingPick: CountDownLatch? = null
    @Volatile
    private var pickResult: JSONObject? = null
    @Volatile
    private var pendingVpn: CountDownLatch? = null
    @Volatile
    private var vpnGranted = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        current = this
        Core.init(applicationContext)

        web = WebView(this)
        web.setBackgroundColor(0xFFF4F6FB.toInt())
        val s = web.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.allowFileAccess = true
        s.textZoom = 100
        s.setSupportZoom(false)
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url.toString()
                // 只允许本地打包页面，防止外部页面获得 AndroidBridge 能力
                return !(u.startsWith("file:///android_asset/") || u == "about:blank")
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(cm: ConsoleMessage): Boolean {
                Log.d(TAG, "JS: ${cm.message()} (${cm.sourceId()}:${cm.lineNumber()})")
                return true
            }
        }
        web.addJavascriptInterface(Bridge(this), "AndroidBridge")
        setContentView(web)
        web.loadUrl("file:///android_asset/web/index.html#plat=android")

        Thread({ Core.startup() }, "clash-startup").start()
    }

    override fun onDestroy() {
        if (current === this) current = null
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        moveTaskToBack(true)
    }

    // ---------------- VPN ----------------

    /** 在桥接线程中调用：必要时弹 VPN 授权框，然后启动服务。返回是否已发出启动请求。 */
    fun requestVpnStart(): Boolean {
        val prep: Intent? = VpnService.prepare(this)
        if (prep != null) {
            val latch = CountDownLatch(1)
            pendingVpn = latch
            vpnGranted = false
            runOnUiThread {
                try {
                    @Suppress("DEPRECATION")
                    startActivityForResult(prep, REQ_VPN)
                } catch (e: Exception) {
                    Log.e(TAG, "无法打开 VPN 授权界面: ${e.message}")
                    latch.countDown()
                }
            }
            val ok = try {
                latch.await(120, TimeUnit.SECONDS)
            } catch (_: InterruptedException) {
                false
            }
            pendingVpn = null
            if (!ok || !vpnGranted) return false
        }
        runOnUiThread { requestNotificationPermission() }
        return try {
            startService(Intent(this, ClashVpnService::class.java).setAction(ClashVpnService.ACTION_START))
            true
        } catch (e: Exception) {
            Log.e(TAG, "启动 VPN 服务失败: ${e.message}")
            false
        }
    }

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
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
        try {
            startService(Intent(this, ClashVpnService::class.java).setAction(ClashVpnService.ACTION_STOP))
        } catch (e: Exception) {
            Log.e(TAG, "停止 VPN 服务失败: ${e.message}")
            try {
                stopService(Intent(this, ClashVpnService::class.java))
            } catch (_: Exception) {
            }
        }
    }

    // ---------------- profile file picker ----------------

    fun pickProfileFileBlocking(): JSONObject {
        val latch = CountDownLatch(1)
        synchronized(pickLock) {
            if (pendingPick != null) {
                return JSONObject().put("ok", false).put("error", "已有文件选择窗口")
            }
            pendingPick = latch
            pickResult = null
        }
        runOnUiThread {
            try {
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                @Suppress("DEPRECATION")
                startActivityForResult(intent, REQ_PICK)
            } catch (e: Exception) {
                Log.e(TAG, "打开文件选择器失败: ${e.message}")
                finishPick(JSONObject().put("ok", false).put("error", "无法打开文件选择器: ${e.message}"))
            }
        }
        val ok = try {
            latch.await(180, TimeUnit.SECONDS)
        } catch (_: InterruptedException) {
            false
        }
        synchronized(pickLock) {
            pendingPick = null
        }
        if (!ok) return JSONObject().put("ok", false).put("error", "选择文件超时")
        return pickResult ?: JSONObject().put("canceled", true)
    }

    private fun finishPick(result: JSONObject) {
        val latch = synchronized(pickLock) { pendingPick }
        pickResult = result
        latch?.countDown()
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
        if (requestCode == REQ_VPN) {
            vpnGranted = resultCode == RESULT_OK
            pendingVpn?.countDown()
            return
        }
        if (requestCode == REQ_PICK) {
            if (resultCode != RESULT_OK || data?.data == null) {
                finishPick(JSONObject().put("canceled", true))
                return
            }
            val uri = data.data!!
            Thread({
                val res = try {
                    val name = queryDisplayName(uri)
                    val bytes = contentResolver.openInputStream(uri)?.use { Core.readLimited(it, 8 * 1024 * 1024) }
                        ?: throw RuntimeException("无法读取文件")
                    if (bytes.size > 8 * 1024 * 1024) throw RuntimeException("文件过大（超过 8MB）")
                    Core.importProfileText(name, String(bytes, Charsets.UTF_8))
                } catch (e: Exception) {
                    JSONObject().put("ok", false).put("error", "读取文件失败: ${e.message}")
                }
                finishPick(res)
            }, "clash-pick").start()
        }
    }
}
