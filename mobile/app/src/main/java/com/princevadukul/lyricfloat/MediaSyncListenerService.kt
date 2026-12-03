package com.princevadukul.lyricfloat

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.service.notification.NotificationListenerService

class MediaSyncListenerService : NotificationListenerService() {

    private var sessionManager: MediaSessionManager? = null
    private var activeController: MediaController? = null

    private val controllerCallback = object : MediaController.Callback() {
        override fun onMetadataChanged(metadata: MediaMetadata?) {
            pushActiveState()
        }
        override fun onPlaybackStateChanged(state: PlaybackState?) {
            pushActiveState()
        }
    }

    private val sessionsChangedListener = MediaSessionManager.OnActiveSessionsChangedListener { controllers ->
        attachTopController(controllers)
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        try {
            sessionManager = getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager
            val comp = ComponentName(this, MediaSyncListenerService::class.java)
            sessionManager?.addOnActiveSessionsChangedListener(sessionsChangedListener, comp)
            attachTopController(sessionManager?.getActiveSessions(comp))
        } catch (_: Exception) {}
    }

    override fun onDestroy() {
        try {
            activeController?.unregisterCallback(controllerCallback)
            sessionManager?.removeOnActiveSessionsChangedListener(sessionsChangedListener)
        } catch (_: Exception) {}
        super.onDestroy()
    }

    private fun attachTopController(controllers: List<MediaController>?) {
        activeController?.unregisterCallback(controllerCallback)
        activeController = controllers?.firstOrNull { it.packageName != packageName }
        activeController?.registerCallback(controllerCallback)
        pushActiveState()
    }

    private fun pushActiveState() {
        val ctrl = activeController ?: return
        val meta = ctrl.metadata ?: return
        val pb = ctrl.playbackState
        val title = meta.getString(MediaMetadata.METADATA_KEY_TITLE) ?: return
        val artist = meta.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: ""
        val dur = meta.getLong(MediaMetadata.METADATA_KEY_DURATION)
        val pos = pb?.position ?: 0L
        val isPlaying = pb?.state == PlaybackState.STATE_PLAYING

        val intent = Intent(FloatingLyricsService.ACTION_EXTERNAL_MEDIA).apply {
            setPackage(packageName)
            putExtra("title", title)
            putExtra("artist", artist)
            putExtra("durationMs", dur)
            putExtra("positionMs", pos)
            putExtra("isPlaying", isPlaying)
        }
        sendBroadcast(intent)
    }
}
