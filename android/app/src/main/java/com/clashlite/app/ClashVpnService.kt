package com.clashlite.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.service.quicksettings.TileService
import android.util.Log

class ClashVpnService : VpnService() {
    companion object {
        private const val TAG = "ClashLite"
        const val ACTION_START = "com.clashlite.app.action.START"
        const val ACTION_STOP = "com.clashlite.app.action.STOP"
        const val ACTION_REFRESH = "com.clashlite.app.action.REFRESH"
        const val ACTION_REBUILD = "com.clashlite.app.action.REBUILD"
        private const val CHANNEL_ID = "vpn_status"
        private const val NOTIF_ID = 1001
    }

    private var tun: ParcelFileDescriptor? = null
    private var dupFd: Int = -1
    @Volatile
    private var running = false
    @Volatile
    private var netCallback: ConnectivityManager.NetworkCallback? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Core.init(applicationContext)
        when (intent?.action) {
            ACTION_START -> {
                enterForeground()
                startVpn()
            }
            ACTION_STOP -> stopVpn()
            ACTION_REBUILD -> {
                if (running) {
                    enterForeground()
                    restartVpnInterface()
                }
            }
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
        val subtitle = Core.notificationSummary()
        b.setSmallIcon(R.drawable.ic_stat_vpn)
            .setContentTitle("Clash Lite 运行中")
            .setContentText(subtitle)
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

    private fun requestTileSync() {
        try {
            TileService.requestListeningState(this, ComponentName(this, ClashTileService::class.java))
        } catch (_: Exception) {
        }
    }

    private fun registerNetworkCallback() {
        unregisterNetworkCallback()
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val req = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
                .build()
            val cb = object : ConnectivityManager.NetworkCallback() {
                private var selected: Network? = null

                override fun onAvailable(network: Network) {
                    if (netCallback !== this) return
                    try {
                        if (setUnderlyingNetworks(arrayOf(network))) selected = network
                    } catch (e: Exception) {
                        Log.w(TAG, "setUnderlyingNetworks 失败: ${e.message}")
                    }
                }

                override fun onLost(network: Network) {
                    if (netCallback !== this || selected != network) return
                    selected = null
                    try {
                        setUnderlyingNetworks(null)
                    } catch (_: Exception) {
                    }
                }
            }
            netCallback = cb
            cm.registerNetworkCallback(req, cb)
        } catch (e: Exception) {
            netCallback = null
            Log.w(TAG, "注册网络切换监听失败: ${e.message}")
        }
    }

    private fun unregisterNetworkCallback() {
        val cb = netCallback
        netCallback = null
        if (cb != null) {
            try {
                val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
                cm.unregisterNetworkCallback(cb)
            } catch (_: Exception) {
            }
        }
    }

    private fun applyPerAppProxy(b: Builder) {
        val (mode, pkgs) = Core.getAppProxyConfig()
        when (mode) {
            "whitelist" -> {
                var added = 0
                for (pkg in pkgs) {
                    if (pkg == packageName || pkg.isBlank()) continue
                    try {
                        b.addAllowedApplication(pkg)
                        added++
                    } catch (_: Exception) {
                    }
                }
                check(validAppSelection(mode, added)) { "没有可代理的应用，请重新选择" }
            }
            "blacklist" -> {
                try {
                    b.addDisallowedApplication(packageName)
                } catch (_: Exception) {
                }
                for (pkg in pkgs) {
                    if (pkg == packageName || pkg.isBlank()) continue
                    try {
                        b.addDisallowedApplication(pkg)
                    } catch (_: Exception) {
                    }
                }
            }
            else -> {
                try {
                    b.addDisallowedApplication(packageName)
                } catch (e: Exception) {
                    Log.w(TAG, "addDisallowedApplication 失败: ${e.message}")
                }
            }
        }
    }

    private fun buildTunBuilder(): Builder {
        val b = Builder()
            .setSession("Clash Lite")
            .setMtu(1500)
            // IPv4 TUN + 默认路由
            .addAddress("172.19.0.1", 30)
            .addRoute("0.0.0.0", 0)
            .addDnsServer("172.19.0.2")
            // IPv6 TUN + 默认路由，防止 4G/5G 双栈环境下 IPv6 流量绕过 VPN 泄漏
            .addAddress("fdfe:dcba:9876::1", 126)
            .addRoute("::", 0)
            .addDnsServer("fdfe:dcba:9876::2")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            b.setMetered(false)
        }
        applyPerAppProxy(b)
        return b
    }

    private fun restartVpnInterface() {
        val oldDup = dupFd
        dupFd = -1
        cleanupTun()
        running = false
        startVpn()
        if (!running && oldDup >= 3) Core.onVpnStopped(oldDup)
    }

    private fun startVpn() {
        if (running) return
        try {
            val pfd = buildTunBuilder().establish() ?: throw RuntimeException("无法建立 VPN 接口")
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
            dupFd = dup
            running = true
            registerNetworkCallback()
            Log.i(TAG, "VPN 已建立 raw=$raw -> fd=$dup")
            Core.onVpnEstablished(dup)
            requestTileSync()
        } catch (e: Exception) {
            Log.e(TAG, "VPN 启动失败: ${e.message}")
            unregisterNetworkCallback()
            cleanupTun()
            dupFd = -1
            running = false
            requestTileSync()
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
        val fdToRelease = dupFd
        running = false
        dupFd = -1
        unregisterNetworkCallback()
        cleanupTun()
        if (wasRunning) {
            Log.i(TAG, "VPN 已停止")
            Core.onVpnStopped(fdToRelease)
        } else if (fdToRelease >= 3) {
            Core.onVpnStopped(fdToRelease)
        }
        requestTileSync()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onRevoke() {
        stopVpn()
        super.onRevoke()
    }

    override fun onDestroy() {
        val wasRunning = running
        val fdToRelease = dupFd
        running = false
        dupFd = -1
        unregisterNetworkCallback()
        cleanupTun()
        if (wasRunning) {
            Core.onVpnStopped(fdToRelease)
        } else if (fdToRelease >= 3) {
            Core.onVpnStopped(fdToRelease)
        }
        requestTileSync()
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }
}
