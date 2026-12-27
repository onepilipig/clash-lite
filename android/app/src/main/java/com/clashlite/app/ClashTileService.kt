package com.clashlite.app

import android.content.Intent
import android.net.VpnService
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** Android 下拉状态栏快捷开关磁贴：一键启停 VPN 代理。 */
class ClashTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        syncTile()
    }

    override fun onClick() {
        super.onClick()
        Core.init(applicationContext)
        if (Core.vpnActive) {
            Core.stopVpnDirect()
            syncTile(false)
            return
        }
        val prep = VpnService.prepare(this)
        if (prep != null || !Core.hasActiveProfile()) {
            // 首次需要授权 VPN 或尚未导入订阅时拉起主界面
            val open = Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            if (Build.VERSION.SDK_INT >= 34) {
                startActivityAndCollapse(
                    android.app.PendingIntent.getActivity(
                        this, 2001, open,
                        android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
                    )
                )
            } else {
                // API 24–33 only. The PendingIntent overload requires API 34.
                @Suppress("DEPRECATION", "StartActivityAndCollapseDeprecated")
                startActivityAndCollapse(open)
            }
            return
        }
        val start = Intent(this, ClashVpnService::class.java).setAction(ClashVpnService.ACTION_START)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(start)
        } else {
            startService(start)
        }
        syncTile(true)
    }

    private fun syncTile(overrideActive: Boolean? = null) {
        val tile = qsTile ?: return
        val active = overrideActive ?: Core.vpnActive
        tile.state = if (active) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.label = "Clash Lite"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            tile.subtitle = if (active) "代理已开启" else "已断开"
        }
        tile.updateTile()
    }
}
