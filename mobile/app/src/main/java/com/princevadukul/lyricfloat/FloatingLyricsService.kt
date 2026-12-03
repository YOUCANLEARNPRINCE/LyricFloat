package com.princevadukul.lyricfloat

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

data class RadioStation(val name: String, val url: String, val label: String)
data class LrcLine(val timeMs: Long, val text: String)

class FloatingLyricsService : Service() {

    companion object {
        const val CHANNEL_ID = "lyricfloat_playback"
        const val ACTION_EXTERNAL_MEDIA = "com.princevadukul.lyricfloat.EXTERNAL_MEDIA"
        const val ACTION_STATE_UPDATE = "com.princevadukul.lyricfloat.STATE_UPDATE"
        const val CMD_RADIO_PLAY = "RADIO_PLAY"
        const val CMD_RADIO_TOGGLE = "RADIO_TOGGLE"
        const val CMD_RADIO_NEXT = "RADIO_NEXT"
        const val CMD_OVERLAY_TOGGLE = "OVERLAY_TOGGLE"

        val STATIONS = mapOf(
            "english" to listOf(
                RadioStation("Capital UK", "https://media-ssl.musicradio.com/CapitalUK", "24/7 English Hits"),
                RadioStation("Heart 80s", "https://media-ssl.musicradio.com/Heart80sMP3", "24/7 English Classics"),
                RadioStation("Classic Vinyl HD", "https://icecast.walmradio.com:8443/classic", "24/7 English Vinyl")
            ),
            "hindi" to listOf(
                RadioStation("Hindi Gold Radio", "https://azuracast.vibesounds.in:8010/radio.mp3", "24/7 Hindi Gold"),
                RadioStation("Bollywood Gaane Purane", "https://stream.zeno.fm/6n6ewddtad0uv", "24/7 Hindi Retro"),
                RadioStation("Hits Of Kishore Kumar", "https://stream.zeno.fm/0ghtfp8ztm0uv", "24/7 Hindi Evergreen")
            ),
            "gujarati" to listOf(
                RadioStation("Rangilo Gujarat 24/7", "http://s9.voscast.com:7402/stream", "24/7 Gujarati Radio"),
                RadioStation("Desi & Gujarati Mix", "https://stream.zeno.fm/8ty8szwpwfeuv", "24/7 Gujarati / Desi")
            )
        )
    }

    private val handler = Handler(Looper.getMainLooper())
    private val ioPool = Executors.newSingleThreadExecutor()

    private var mediaPlayer: MediaPlayer? = null
    private var currentCat = "english"
    private var stationIdx = 0
    private var radioPlaying = false

    private var windowManager: WindowManager? = null
    private var overlayView: LinearLayout? = null
    private var overlayLyricText: TextView? = null
    private var overlayMetaText: TextView? = null
    private var overlayVisible = false

    private var currentTitle = "LyricFloat Ready"
    private var currentArtist = "Tap English / Hindi / Gujarati"
    private var currentLyric = "Ready for 24/7 Radio or Spotify sync"
    private var lrcLines: List<LrcLine> = emptyList()
    private var extPosMs = 0L
    private var extUpdatedAt = 0L
    private var extPlaying = false
    private var lastFetchedKey = ""

    private val externalReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != ACTION_EXTERNAL_MEDIA) return
            val title = intent.getStringExtra("title") ?: return
            val artist = intent.getStringExtra("artist") ?: ""
            val dur = intent.getLongExtra("durationMs", 0L)
            extPosMs = intent.getLongExtra("positionMs", 0L)
            extPlaying = intent.getBooleanExtra("isPlaying", false)
            extUpdatedAt = System.currentTimeMillis()
            currentTitle = title
            currentArtist = artist

            if (extPlaying && radioPlaying) {
                pauseRadioInternal()
            }

            val key = "$artist|$title"
            if (key != lastFetchedKey) {
                lastFetchedKey = key
                fetchLyrics(title, artist, dur)
            }
            broadcastUiState()
        }
    }

    private val tickRunnable = object : Runnable {
        override fun run() {
            if (extPlaying && lrcLines.isNotEmpty()) {
                val nowPos = extPosMs + (System.currentTimeMillis() - extUpdatedAt)
                val active = lrcLines.lastOrNull { it.timeMs <= nowPos }
                if (active != null && active.text != currentLyric) {
                    currentLyric = active.text
                    updateOverlayText()
                    broadcastUiState()
                }
            }
            handler.postDelayed(this, 250)
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(101, buildNotification("LyricFloat Active"))
        val filter = IntentFilter(ACTION_EXTERNAL_MEDIA)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(externalReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(externalReceiver, filter)
        }
        handler.post(tickRunnable)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            CMD_RADIO_PLAY -> {
                currentCat = intent.getStringExtra("category") ?: currentCat
                stationIdx = 0
                startRadioStream()
            }
            CMD_RADIO_TOGGLE -> {
                if (radioPlaying) pauseRadioInternal() else startRadioStream()
            }
            CMD_RADIO_NEXT -> {
                val list = STATIONS[currentCat] ?: STATIONS["english"]!!
                stationIdx = (stationIdx + 1) % list.size
                startRadioStream()
            }
            CMD_OVERLAY_TOGGLE -> {
                if (overlayVisible) hideOverlay() else showOverlay()
            }
        }
        broadcastUiState()
        return START_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacks(tickRunnable)
        try { unregisterReceiver(externalReceiver) } catch (_: Exception) {}
        hideOverlay()
        pauseRadioInternal()
        ioPool.shutdownNow()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startRadioStream() {
        val list = STATIONS[currentCat] ?: STATIONS["english"]!!
        val station = list[stationIdx % list.size]
        currentTitle = station.name
        currentArtist = station.label
        currentLyric = "Streaming live • ${station.name}"
        lrcLines = emptyList()
        extPlaying = false
        radioPlaying = true
        updateOverlayText()
        broadcastUiState()

        try {
            mediaPlayer?.release()
        } catch (_: Exception) {}

        val mp = MediaPlayer().apply {
            setAudioAttributes(
                AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .build()
            )
            setDataSource(station.url)
            setOnPreparedListener {
                if (radioPlaying) it.start()
                updateNotification("${station.name} (${currentCat.replaceFirstChar { c -> c.uppercase() }})")
            }
            setOnErrorListener { _, _, _ ->
                radioPlaying = false
                broadcastUiState()
                true
            }
            prepareAsync()
        }
        mediaPlayer = mp
    }

    private fun pauseRadioInternal() {
        radioPlaying = false
        try {
            mediaPlayer?.stop()
            mediaPlayer?.release()
        } catch (_: Exception) {}
        mediaPlayer = null
        updateNotification("LyricFloat Paused")
        broadcastUiState()
    }

    private fun fetchLyrics(title: String, artist: String, durationMs: Long) {
        currentLyric = "Fetching lyrics..."
        updateOverlayText()
        ioPool.execute {
            try {
                val t = URLEncoder.encode(title, "UTF-8")
                val a = URLEncoder.encode(artist, "UTF-8")
                val d = (durationMs / 1000L).coerceAtLeast(0L)
                val url = URL("https://lrclib.net/api/get?track_name=$t&artist_name=$a&duration=$d")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    connectTimeout = 5000
                    readTimeout = 5000
                    setRequestProperty("User-Agent", "LyricFloatMobile/1.0")
                }
                if (conn.responseCode == 200) {
                    val body = conn.inputStream.bufferedReader().readText()
                    val json = JSONObject(body)
                    val synced = json.optString("syncedLyrics", "")
                    val parsed = parseLrc(synced)
                    handler.post {
                        lrcLines = parsed
                        currentLyric = if (parsed.isNotEmpty()) parsed.first().text else "Synced lyrics not found"
                        updateOverlayText()
                        broadcastUiState()
                    }
                } else {
                    handler.post {
                        lrcLines = emptyList()
                        currentLyric = "$title — $artist"
                        updateOverlayText()
                        broadcastUiState()
                    }
                }
            } catch (_: Exception) {}
        }
    }

    private fun parseLrc(raw: String): List<LrcLine> {
        if (raw.isBlank()) return emptyList()
        val out = mutableListOf<LrcLine>()
        val re = Regex("""\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?](.*)""")
        for (line in raw.lines()) {
            val m = re.matchEntire(line.trim()) ?: continue
            val min = m.groupValues[1].toLongOrNull() ?: continue
            val sec = m.groupValues[2].toLongOrNull() ?: continue
            val msPart = m.groupValues[3].padEnd(3, '0').take(3).toLongOrNull() ?: 0L
            val text = m.groupValues[4].replace(Regex("""<\d{1,3}:\d{2}(?:\.\d{1,3})?>"""), "").trim()
            if (text.isNotEmpty()) {
                out.add(LrcLine(min * 60_000 + sec * 1000 + msPart, text))
            }
        }
        return out.sortedBy { it.timeMs }
    }

    private fun showOverlay() {
        if (!Settings.canDrawOverlays(this) || overlayVisible) return
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(36, 20, 36, 20)
            background = GradientDrawable().apply {
                setColor(Color.argb(232, 11, 13, 19))
                cornerRadius = 48f
                setStroke(2, Color.argb(70, 255, 255, 255))
            }
        }

        val meta = TextView(this).apply {
            text = "$currentTitle • $currentArtist"
            setTextColor(Color.argb(180, 148, 163, 184))
            textSize = 11f
            maxLines = 1
        }
        val lyric = TextView(this).apply {
            text = currentLyric
            setTextColor(Color.WHITE)
            textSize = 14f
            maxLines = 2
        }
        container.addView(meta)
        container.addView(lyric)

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = 120
        }

        var startX = 0
        var startY = 0
        var touchX = 0f
        var touchY = 0f
        container.setOnTouchListener { _, ev ->
            when (ev.action) {
                MotionEvent.ACTION_DOWN -> {
                    startX = params.x; startY = params.y
                    touchX = ev.rawX; touchY = ev.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    params.x = startX + (ev.rawX - touchX).toInt()
                    params.y = startY + (ev.rawY - touchY).toInt()
                    windowManager?.updateViewLayout(container, params)
                    true
                }
                else -> false
            }
        }

        windowManager?.addView(container, params)
        overlayView = container
        overlayMetaText = meta
        overlayLyricText = lyric
        overlayVisible = true
    }

    private fun hideOverlay() {
        try {
            if (overlayVisible && overlayView != null) {
                windowManager?.removeView(overlayView)
            }
        } catch (_: Exception) {}
        overlayView = null
        overlayVisible = false
    }

    private fun updateOverlayText() {
        overlayMetaText?.text = "$currentTitle • $currentArtist"
        overlayLyricText?.text = currentLyric
    }

    private fun broadcastUiState() {
        val intent = Intent(ACTION_STATE_UPDATE).apply {
            setPackage(packageName)
            putExtra("title", currentTitle)
            putExtra("artist", currentArtist)
            putExtra("lyric", currentLyric)
            putExtra("category", currentCat)
            putExtra("radioPlaying", radioPlaying)
            putExtra("overlayVisible", overlayVisible)
        }
        sendBroadcast(intent)
    }

    private fun createNotificationChannel() {
        val mgr = getSystemService(NotificationManager::class.java)
        val ch = NotificationChannel(CHANNEL_ID, "LyricFloat Playback", NotificationManager.IMPORTANCE_LOW)
        mgr.createNotificationChannel(ch)
    }

    private fun buildNotification(text: String): Notification {
        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("LyricFloat")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .build()
    }

    private fun updateNotification(text: String) {
        val mgr = getSystemService(NotificationManager::class.java)
        mgr.notify(101, buildNotification(text))
    }
}
