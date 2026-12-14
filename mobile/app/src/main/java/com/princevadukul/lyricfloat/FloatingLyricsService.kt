package com.princevadukul.lyricfloat

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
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
import org.json.JSONArray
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
    private var tickRunning = false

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
            syncTickLoop()
            updateOverlayText()
            broadcastUiState()
        }
    }

    private val tickRunnable = object : Runnable {
        override fun run() {
            if (!extPlaying || lrcLines.isEmpty()) {
                tickRunning = false
                return
            }
            val nowPos = extPosMs + (System.currentTimeMillis() - extUpdatedAt)
            val active = lrcLines.lastOrNull { it.timeMs <= nowPos }
            if (active != null && active.text != currentLyric) {
                currentLyric = active.text
                updateOverlayText()
                broadcastUiState()
            }
            handler.postDelayed(this, 250)
        }
    }

    private fun syncTickLoop() {
        val shouldRun = extPlaying && lrcLines.isNotEmpty()
        if (shouldRun && !tickRunning) {
            tickRunning = true
            handler.post(tickRunnable)
        } else if (!shouldRun && tickRunning) {
            tickRunning = false
            handler.removeCallbacks(tickRunnable)
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        val notif = buildNotification("LyricFloat Active")
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(101, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        } else {
            startForeground(101, notif)
        }
        val filter = IntentFilter(ACTION_EXTERNAL_MEDIA)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(externalReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(externalReceiver, filter)
        }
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
        tickRunning = false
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
        currentLyric = "Connecting • ${station.name}"
        lrcLines = emptyList()
        extPlaying = false
        radioPlaying = true
        syncTickLoop()
        updateOverlayText()
        broadcastUiState()

        try {
            mediaPlayer?.release()
        } catch (_: Exception) {}
        mediaPlayer = null

        try {
            val mp = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .build()
                )
                setDataSource(station.url)
                setOnPreparedListener {
                    if (radioPlaying) {
                        it.start()
                        currentLyric = "Streaming live • ${station.name}"
                        updateOverlayText()
                        broadcastUiState()
                        updateNotification("${station.name} (${currentCat.replaceFirstChar { c -> c.uppercase() }})")
                    }
                }
                setOnErrorListener { _, _, _ ->
                    radioPlaying = false
                    currentLyric = "Stream unavailable — tap Next Station"
                    updateOverlayText()
                    broadcastUiState()
                    true
                }
                prepareAsync()
            }
            mediaPlayer = mp
        } catch (_: Exception) {
            radioPlaying = false
            currentLyric = "Stream unavailable — tap Next Station"
            updateOverlayText()
            broadcastUiState()
        }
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

    private fun cleanTrackTitle(raw: String): String {
        return raw
            .replace(Regex("""\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric\s*video|lyrics|remastered(?:\s*\d{4})?|feat\.?[^\)\]]*)[\)\]]""", RegexOption.IGNORE_CASE), "")
            .replace(Regex("""\s+"""), " ")
            .trim()
    }

    private fun httpGetString(urlStr: String): String? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                connectTimeout = 5000
                readTimeout = 5000
                setRequestProperty("User-Agent", "LyricFloatMobile/1.1")
            }
            if (conn.responseCode == 200) {
                conn.inputStream.bufferedReader().use { it.readText() }
            } else {
                null
            }
        } catch (_: Exception) {
            null
        } finally {
            try { conn?.disconnect() } catch (_: Exception) {}
        }
    }

    private fun fetchLyrics(title: String, artist: String, durationMs: Long) {
        val reqKey = "$artist|$title"
        currentLyric = "Fetching lyrics..."
        updateOverlayText()
        ioPool.execute {
            try {
                val cleanedTitle = cleanTrackTitle(title).ifBlank { title }
                val t = URLEncoder.encode(cleanedTitle, "UTF-8")
                val a = URLEncoder.encode(artist, "UTF-8")
                val durSec = (durationMs / 1000L).coerceAtLeast(0L)
                val getUrl = if (durSec > 0L) {
                    "https://lrclib.net/api/get?track_name=$t&artist_name=$a&duration=$durSec"
                } else {
                    "https://lrclib.net/api/get?track_name=$t&artist_name=$a"
                }

                var parsed: List<LrcLine> = emptyList()
                val body = httpGetString(getUrl)
                if (body != null) {
                    val json = JSONObject(body)
                    parsed = parseLrc(json.optString("syncedLyrics", ""))
                }

                // Fallback to LRCLIB /api/search if exact /api/get missed
                if (parsed.isEmpty()) {
                    val q = URLEncoder.encode("$cleanedTitle $artist".trim(), "UTF-8")
                    val searchBody = httpGetString("https://lrclib.net/api/search?q=$q")
                    if (searchBody != null) {
                        val arr = JSONArray(searchBody)
                        for (i in 0 until arr.length()) {
                            val item = arr.optJSONObject(i) ?: continue
                            val candidate = parseLrc(item.optString("syncedLyrics", ""))
                            if (candidate.isNotEmpty()) {
                                parsed = candidate
                                break
                            }
                        }
                    }
                }

                handler.post {
                    if (lastFetchedKey != reqKey) return@post
                    lrcLines = parsed
                    currentLyric = if (parsed.isNotEmpty()) parsed.first().text else "$title — $artist"
                    syncTickLoop()
                    updateOverlayText()
                    broadcastUiState()
                }
            } catch (_: Exception) {
                handler.post {
                    if (lastFetchedKey != reqKey) return@post
                    lrcLines = emptyList()
                    currentLyric = "$title — $artist"
                    syncTickLoop()
                    updateOverlayText()
                    broadcastUiState()
                }
            }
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
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(34, 18, 22, 18)
            background = GradientDrawable().apply {
                setColor(Color.argb(232, 11, 13, 19))
                cornerRadius = 48f
                setStroke(2, Color.argb(45, 255, 255, 255))
            }
        }

        val textCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                marginEnd = 20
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
        textCol.addView(meta)
        textCol.addView(lyric)

        val closeBtn = TextView(this).apply {
            text = "×"
            setTextColor(Color.argb(190, 226, 232, 240))
            textSize = 18f
            setPadding(16, 4, 12, 4)
            setOnClickListener {
                hideOverlay()
                broadcastUiState()
            }
        }

        container.addView(textCol)
        container.addView(closeBtn)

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
        overlayMetaText = null
        overlayLyricText = null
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
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val pendingIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags)

        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("LyricFloat")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentIntent(pendingIntent)
            .build()
    }

    private fun updateNotification(text: String) {
        val mgr = getSystemService(NotificationManager::class.java)
        mgr.notify(101, buildNotification(text))
    }
}
