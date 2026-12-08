package com.princevadukul.lyricfloat

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class MainActivity : Activity() {

    private lateinit var titleText: TextView
    private lateinit var artistText: TextView
    private lateinit var lyricText: TextView
    private lateinit var playBtn: Button
    private lateinit var overlayBtn: Button
    private lateinit var syncPermBtn: Button

    private val uiReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != FloatingLyricsService.ACTION_STATE_UPDATE) return
            titleText.text = intent.getStringExtra("title") ?: "LyricFloat"
            artistText.text = intent.getStringExtra("artist") ?: ""
            lyricText.text = intent.getStringExtra("lyric") ?: ""
            val playing = intent.getBooleanExtra("radioPlaying", false)
            val overlay = intent.getBooleanExtra("overlayVisible", false)
            playBtn.text = if (playing) "Pause Radio" else "Play Radio"
            if (Settings.canDrawOverlays(this@MainActivity)) {
                overlayBtn.text = if (overlay) "Hide Floating Pill" else "Show Floating Pill"
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#0B0D13"))
            setPadding(48, 72, 48, 48)
        }

        val header = TextView(this).apply {
            text = "LyricFloat Mobile"
            setTextColor(Color.WHITE)
            textSize = 24f
        }
        val sub = TextView(this).apply {
            text = "Liquid Glass Floating Lyrics & 24/7 Radio"
            setTextColor(Color.parseColor("#8C92A0"))
            textSize = 13f
        }
        root.addView(header)
        root.addView(sub)

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(40, 36, 40, 36)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#141720"))
                cornerRadius = 36f
                setStroke(2, Color.parseColor("#2A2F3D"))
            }
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lp.topMargin = 48
            layoutParams = lp
        }

        titleText = TextView(this).apply {
            text = "LyricFloat Ready"
            setTextColor(Color.WHITE)
            textSize = 18f
        }
        artistText = TextView(this).apply {
            text = "Tap English / Hindi / Gujarati below"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 13f
        }
        lyricText = TextView(this).apply {
            text = "Synced lyrics appear here and in the floating pill"
            setTextColor(Color.parseColor("#38BDF8"))
            textSize = 16f
            setPadding(0, 28, 0, 12)
        }
        card.addView(titleText)
        card.addView(artistText)
        card.addView(lyricText)
        root.addView(card)

        // Language Category Row
        val catRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lp.topMargin = 36
            layoutParams = lp
        }

        for ((key, label) in listOf("english" to "English", "hindi" to "Hindi", "gujarati" to "Gujarati")) {
            val b = Button(this).apply {
                text = label
                setTextColor(Color.WHITE)
                background = GradientDrawable().apply {
                    setColor(Color.parseColor("#1E2433"))
                    cornerRadius = 40f
                }
                val lp = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                lp.setMargins(8, 0, 8, 0)
                layoutParams = lp
                setOnClickListener {
                    sendServiceCmd(FloatingLyricsService.CMD_RADIO_PLAY, key)
                }
            }
            catRow.addView(b)
        }
        root.addView(catRow)

        // Transport Row
        val ctrlRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lp.topMargin = 24
            layoutParams = lp
        }

        playBtn = Button(this).apply {
            text = "Play Radio"
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#2563EB"))
                cornerRadius = 32f
            }
            val lp = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            lp.setMargins(8, 0, 8, 0)
            layoutParams = lp
            setOnClickListener { sendServiceCmd(FloatingLyricsService.CMD_RADIO_TOGGLE) }
        }
        val nextBtn = Button(this).apply {
            text = "Next Station"
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1E2433"))
                cornerRadius = 32f
            }
            val lp = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            lp.setMargins(8, 0, 8, 0)
            layoutParams = lp
            setOnClickListener { sendServiceCmd(FloatingLyricsService.CMD_RADIO_NEXT) }
        }
        ctrlRow.addView(playBtn)
        ctrlRow.addView(nextBtn)
        root.addView(ctrlRow)

        overlayBtn = Button(this).apply {
            text = "Show Floating Pill"
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1B202C"))
                cornerRadius = 28f
            }
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lp.topMargin = 32
            layoutParams = lp
            setOnClickListener {
                if (!Settings.canDrawOverlays(this@MainActivity)) {
                    startActivity(
                        Intent(
                            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:$packageName")
                        )
                    )
                } else {
                    sendServiceCmd(FloatingLyricsService.CMD_OVERLAY_TOGGLE)
                }
            }
        }
        root.addView(overlayBtn)

        syncPermBtn = Button(this).apply {
            text = "Enable Spotify / Music App Sync"
            setTextColor(Color.parseColor("#CBD5E1"))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#151822"))
                cornerRadius = 28f
            }
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
            lp.topMargin = 16
            layoutParams = lp
            setOnClickListener {
                startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
            }
        }
        root.addView(syncPermBtn)

        val footer = TextView(this).apply {
            text = "100% Local • Zero Tracking\nCopyright (c) 2026 PrinceVadukul. All Rights Reserved."
            setTextColor(Color.parseColor("#64748B"))
            textSize = 11f
            gravity = Gravity.CENTER
            setPadding(0, 48, 0, 0)
        }
        root.addView(footer)

        setContentView(root)
        updatePermissionUI()

        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1001)
        }
    }

    override fun onResume() {
        super.onResume()
        updatePermissionUI()
    }

    private fun isNotificationListenerEnabled(): Boolean {
        val enabled = Settings.Secure.getString(contentResolver, "enabled_notification_listeners") ?: return false
        return enabled.split(':').any { it.contains(packageName) }
    }

    private fun updatePermissionUI() {
        val hasOverlay = Settings.canDrawOverlays(this)
        if (!hasOverlay) {
            overlayBtn.text = "1. Grant Floating Overlay Permission"
        } else if (overlayBtn.text.startsWith("1.")) {
            overlayBtn.text = "Show Floating Pill"
        }

        val hasMediaSync = isNotificationListenerEnabled()
        if (hasMediaSync) {
            syncPermBtn.text = "Spotify / Music App Sync: Connected ✓"
            syncPermBtn.setTextColor(Color.parseColor("#34D399"))
        } else {
            syncPermBtn.text = "2. Enable Spotify / Music App Sync"
            syncPermBtn.setTextColor(Color.parseColor("#CBD5E1"))
        }
    }

    override fun onStart() {
        super.onStart()
        val filter = IntentFilter(FloatingLyricsService.ACTION_STATE_UPDATE)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(uiReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(uiReceiver, filter)
        }
    }

    override fun onStop() {
        try { unregisterReceiver(uiReceiver) } catch (_: Exception) {}
        super.onStop()
    }

    private fun sendServiceCmd(action: String, category: String? = null) {
        val intent = Intent(this, FloatingLyricsService::class.java).apply {
            this.action = action
            if (category != null) putExtra("category", category)
        }
        startForegroundService(intent)
    }
}
