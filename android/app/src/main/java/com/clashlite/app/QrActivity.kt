@file:Suppress("DEPRECATION")
package com.clashlite.app

import android.Manifest.permission.CAMERA
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.hardware.Camera
import android.os.Bundle
import android.view.*
import android.widget.*
import com.google.zxing.*
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/** Single-frame sampling, no photos stored and no network access. */
class QrActivity : Activity(), SurfaceHolder.Callback {
    private lateinit var surface: SurfaceView
    private var camera: Camera? = null
    private val worker = Executors.newSingleThreadExecutor()
    private val decoding = AtomicBoolean()
    private var active = false

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        surface = SurfaceView(this)
        surface.holder.addCallback(this)
        val layout = FrameLayout(this)
        layout.addView(surface)
        layout.addView(Button(this).apply {
            text = "将订阅二维码对准镜头 · 点击取消"
            setBackgroundColor(0xb0202637.toInt())
            setTextColor(Color.WHITE)
            setOnClickListener { finish() }
        }, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM))
        setContentView(layout)
        if (checkSelfPermission(CAMERA) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(CAMERA), 10)
    }
    override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, permissions, results)
        if (results.firstOrNull() != PackageManager.PERMISSION_GRANTED) finish() else start()
    }
    override fun surfaceCreated(h: SurfaceHolder) = start()
    override fun surfaceChanged(h: SurfaceHolder, f: Int, w: Int, height: Int) = Unit
    override fun surfaceDestroyed(h: SurfaceHolder) = release()
    override fun onResume() { super.onResume(); active = true; start() }
    override fun onPause() { active = false; release(); super.onPause() }
    override fun onDestroy() { worker.shutdownNow(); super.onDestroy() }
    private fun release() {
        val old = camera ?: return
        camera = null
        runCatching { old.setPreviewCallback(null); old.stopPreview() }
        old.release()
    }
    private fun start() {
        if (!active || camera != null || !surface.holder.surface.isValid ||
            checkSelfPermission(CAMERA) != PackageManager.PERMISSION_GRANTED) return
        try {
            val cam = Camera.open()
            camera = cam
            val params = cam.parameters
            val size = params.supportedPreviewSizes.minByOrNull { kotlin.math.abs(it.width - 960) }!!
            params.setPreviewSize(size.width, size.height)
            if (Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE in params.supportedFocusModes)
                params.focusMode = Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE
            cam.parameters = params
            val info = Camera.CameraInfo()
            Camera.getCameraInfo(0,info)
            cam.setDisplayOrientation((info.orientation + 360 - windowManager.defaultDisplay.rotation * 90) % 360)
            cam.setPreviewDisplay(surface.holder)
            cam.setPreviewCallback { bytes, source ->
                if (bytes != null && camera === source && decoding.compareAndSet(false,true)) {
                    worker.execute {
                        val result = runCatching {
                            val y = PlanarYUVLuminanceSource(bytes,size.width,size.height,0,0,size.width,size.height,false)
                            QRCodeReader().decode(BinaryBitmap(HybridBinarizer(y))).text
                        }.getOrNull()
                        runOnUiThread {
                            if (result != null && source === camera && active && !isFinishing) {
                                setResult(RESULT_OK, Intent().putExtra("qr", result))
                                finish()
                            }
                            decoding.set(false)
                        }
                    }
                }
            }
            cam.startPreview()
        } catch (_: Exception) {
            Toast.makeText(this, "无法使用相机，请改用链接或文件导入",Toast.LENGTH_LONG).show()
            finish()
        }
    }
}
