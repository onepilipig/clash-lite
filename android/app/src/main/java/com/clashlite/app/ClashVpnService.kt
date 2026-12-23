package com.clashlite.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.util.Log

class ClashVpnService : VpnService() {
    companion object {
        private const val TAG = "ClashLite"
        const val ACTION_START = "com.clashlite.app.action.START"
        const val ACTION_STOP = "com.clashlite.app.action.STOP"
        const val ACTION_REFRESH = "com.clashlite.app.action.REFRESH"
        private const val CHANNEL_ID = "vpn_status"
        private const val NOTIF_ID = 1001
    }

    private var tun: ParcelFileDescriptor? = null
    @Volatile
    private var running = false

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                enterForeground()
                startVpn()
            }
            ACTION_STOP -> stopVpn()
            ACTION_REFRESH -> if (running) enterForeground() else stopSelf()
            else -> if (!running) stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun enterForeground() {
        try {
            startForeground(NOTIF_ID, buildNotification())
        } catch (e: Exception) {
            Log.w(TAG, "进入前台服务失败: ${e.message}")
        }
    }

    private fun buildNotification(): Notification {
        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stop = PendingIntent.getService(
            this, 1,
            Intent(this, ClashVpnService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val b = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ensureChannel()
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        b.setSmallIcon(R.drawable.ic_stat_vpn)
            .setContentTitle("Clash Lite 运行中")
            .setContentText("VPN 代理已开启")
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setContentIntent(open)
            .addAction(
                Notification.Action.Builder(
                    Icon.createWithResource(this, R.drawable.ic_stat_vpn), "断开", stop
                ).build()
            )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        }
        return b.build()
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return
        val ch = NotificationChannel(CHANNEL_ID, "VPN 状态", NotificationManager.IMPORTANCE_LOW)
        ch.setShowBadge(false)
        nm.createNotificationChannel(ch)
    }

    private fun startVpn() {
        if (running) return
        try {
            val b = Builder()
                .setSession("Clash Lite")
                .setMtu(1500)
                .addAddress("172.19.0.1", 30)
                .addRoute("0.0.0.0", 0)
                .addDnsServer("8.8.8.8")
                .addDnsServer("1.1.1.1")
            try {
                b.addDisallowedApplication(packageName)
            } catch (e: Exception) {
                Log.w(TAG, "addDisallowedApplication 失败: ${e.message}")
            }
            val pfd = b.establish() ?: throw RuntimeException("无法建立 VPN 接口")
            val raw = pfd.fd
            val dup = Native.dupToFreeFd(raw, 700)
            if (dup < 3) {
                try {
                    pfd.close()
                } catch (_: Exception) {
                }
                throw RuntimeException("TUN fd 转发失败")
            }
            tun = pfd
            running = true
            Log.i(TAG, "VPN 已建立 raw=$raw -> fd=$dup")
            Core.onVpnEstablished(dup)
        } catch (e: Exception) {
            Log.e(TAG, "VPN 启动失败: ${e.message}")
            cleanupTun()
            running = false
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    private fun cleanupTun() {
        val t = tun
        tun = null
        if (t != null) {
            try {
                t.close()
            } catch (_: Exception) {
            }
        }
    }

    private fun stopVpn() {
        val wasRunning = running
        running = false
        cleanupTun()
        if (wasRunning) {
            Log.i(TAG, "VPN 已停止")
            Core.onVpnStopped()
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onRevoke() {
        stopVpn()
        super.onRevoke()
    }

    override fun onDestroy() {
        if (running) {
            running = false
            cleanupTun()
            Core.onVpnStopped()
        } else {
            cleanupTun()
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }
}
