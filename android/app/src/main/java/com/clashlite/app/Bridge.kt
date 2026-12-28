package com.clashlite.app

import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

class Bridge(private val activity: MainActivity) {
    private val pool = Executors.newFixedThreadPool(4)

    fun close() = pool.shutdown()

    /** 兼容同步调用接口。 */
    @JavascriptInterface
    fun call(method: String, argsJson: String): String {
        return execute(method, argsJson)
    }

    /** 非阻塞异步桥接接口：在后台线程池执行并通过 window.__onAndroidResult 回调，避免卡住 WebView 主线程。 */
    @JavascriptInterface
    fun callAsync(reqId: String, method: String, argsJson: String) {
        try {
            pool.execute {
                val payload = execute(method, argsJson)
                activity.deliverBridgeResult(reqId, payload)
            }
        } catch (_: java.util.concurrent.RejectedExecutionException) {
            // The WebView was destroyed while a request was queued.
        }
    }

    private fun execute(method: String, argsJson: String): String {
        return try {
            val args = try {
                JSONArray(if (argsJson.isBlank()) "[]" else argsJson)
            } catch (e: Exception) {
                JSONArray()
            }
            dispatch(method, args).toString()
        } catch (e: Throwable) {
            val msg = e.message ?: e.javaClass.simpleName ?: "未知错误"
            JSONObject().put("__err", msg).toString()
        }
    }

    private fun dispatch(method: String, args: JSONArray): JSONObject {
        fun s(i: Int): String = if (args.isNull(i)) "" else args.optString(i, "")
        return when (method) {
            "get_state" -> Core.getState()
            "set_option" -> Core.setOption(s(0), s(1))
            "check_app" -> Core.checkApp()
            "diagnose" -> MobileTools.diagnose(s(0))
            "document" -> activity.document(s(0), s(1))
            "paste" -> activity.paste()
            "import_text" -> Core.importProfileText("导入的配置", s(0))
            "open_page" -> activity.openPage(s(0))
            "get_proxies" -> Core.getProxies()
            "select_proxy" -> Core.selectProxy(s(0), s(1))
            "test_delay" -> Core.testDelay(s(0))
            "test_node_delay" -> Core.testNodeDelay(s(0))
            "set_mode" -> Core.setMode(s(0), if (args.isNull(1)) null else args.getBoolean(1))
            "get_providers" -> Core.getProviders()
            "update_provider" -> Core.updateProvider(s(0))
            "get_connections" -> Core.getConnections()
            "close_connection" -> Core.closeConnection(s(0))
            "close_all_connections" -> Core.closeAllConnections()
            "clear_closed_connections" -> Core.clearClosedConnections()
            "get_rules" -> Core.getRules()
            "get_custom_rules" -> Core.getCustomRules()
            "set_custom_rules" -> Core.setCustomRules(s(0))
            "get_geodata_status" -> Core.getGeodataStatus()
            "update_geodata" -> Core.updateGeodata()
            "get_logs" -> Core.getLogs(args.optInt(0, 300))
            "clear_logs" -> Core.clearLogs()
            "set_system_proxy" -> Core.setSystemProxy(args.optBoolean(0, false))
            "get_profiles" -> Core.getProfiles()
            "import_profile_url" -> {
                val useProxy: Boolean? = if (args.length() > 2 && !args.isNull(2)) args.optBoolean(2) else null
                Core.importProfileUrl(s(0), s(1), useProxy)
            }
            "import_profile_file" -> activity.pickProfileFileBlocking()
            "update_profile" -> {
                val useProxy: Boolean? = if (args.length() > 1 && !args.isNull(1)) args.optBoolean(1) else null
                Core.updateProfile(s(0), useProxy)
            }
            "edit_profile" -> Core.editProfile(s(0), s(1), s(2))
            "select_profile" -> Core.selectProfile(s(0))
            "delete_profile" -> Core.deleteProfile(s(0))
            "set_port" -> Core.setPort(args.optInt(0, 0))
            "set_theme" -> Core.setTheme(s(0))
            "set_setting" -> {
                val k = s(0)
                if (k == "theme") Core.setTheme(s(1)) else Core.setSetting(k, args.optBoolean(1, false))
            }
            "set_ui_visible" -> Core.setUiVisible(args.optBoolean(0, true))
            "get_installed_apps" -> Core.getInstalledApps()
            "set_app_proxy" -> {
                val mode = s(0)
                val arr = args.optJSONArray(1) ?: JSONArray()
                Core.setAppProxy(mode, arr, args.optJSONArray(2))
            }
            "restart_core" -> Core.restartCore()
            "check_core_update" -> Core.checkCoreUpdate()
            "download_core" -> CorePack.download(activity, s(0))
            "switch_core" -> Core.switchCore(s(0))
            "restart_as_admin" -> JSONObject().put("ok", false).put("error", "Android 不适用")
            "open_data_dir" -> Core.openDataDir()
            "win_minimize", "win_maximize", "win_close", "startup", "shutdown" ->
                JSONObject().put("ok", true)
            else -> JSONObject().put("ok", false).put("error", "未知方法: $method")
        }
    }
}
