package com.clashlite.app

import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

class Bridge(private val activity: MainActivity) {
    @JavascriptInterface
    fun call(method: String, argsJson: String): String {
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
            "get_proxies" -> Core.getProxies()
            "select_proxy" -> Core.selectProxy(s(0), s(1))
            "test_delay" -> Core.testDelay(s(0))
            "set_mode" -> Core.setMode(s(0))
            "get_connections" -> Core.getConnections()
            "close_connection" -> Core.closeConnection(s(0))
            "close_all_connections" -> Core.closeAllConnections()
            "get_rules" -> Core.getRules()
            "set_system_proxy" -> Core.setSystemProxy(args.optBoolean(0, false))
            "get_profiles" -> Core.getProfiles()
            "import_profile_url" -> Core.importProfileUrl(s(0), s(1))
            "import_profile_file" -> activity.pickProfileFileBlocking()
            "update_profile" -> Core.updateProfile(s(0))
            "select_profile" -> Core.selectProfile(s(0))
            "delete_profile" -> Core.deleteProfile(s(0))
            "set_port" -> Core.setPort(args.optInt(0, 0))
            "set_setting" -> Core.setSetting(s(0), args.optBoolean(1, false))
            "restart_core" -> Core.restartCore()
            "open_data_dir" -> Core.openDataDir()
            "win_minimize", "win_maximize", "win_close", "startup", "shutdown" ->
                JSONObject().put("ok", true)
            else -> JSONObject().put("ok", false).put("error", "未知方法: $method")
        }
    }
}
