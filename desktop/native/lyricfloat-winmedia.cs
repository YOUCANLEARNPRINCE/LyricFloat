using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Windows.Foundation;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace LyricFloatWinMedia
{
    #region Win32 CoreAudio COM Interop & DWM Helper

    internal static class DwmHelper
    {
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
        private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
        private static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        public static void DisableNonClient(long hwndVal)
        {
            if (hwndVal == 0) return;
            try
            {
                IntPtr hwnd = new IntPtr(hwndVal);
                int policy = 1; // DWMNCRP_DISABLED
                DwmSetWindowAttribute(hwnd, 2 /* DWMWA_NCRENDERING_POLICY */, ref policy, 4);
                long style = GetWindowLongPtr64(hwnd, -16 /* GWL_STYLE */).ToInt64();
                long cleaned = style & ~0x00C40000L; // strip WS_CAPTION (0x00C00000) | WS_THICKFRAME (0x00040000)
                if (cleaned != style)
                {
                    SetWindowLongPtr64(hwnd, -16, new IntPtr(cleaned));
                }
                SetWindowPos(hwnd, IntPtr.Zero, 0, 0, 0, 0, 0x0027 /* SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE */);
            }
            catch { }
        }
    }

    /// <summary>
    /// Photographs the part of the screen behind the player. Only pictures that differ from the
    /// last one are sent, and a screen that stays still is looked at less and less often.
    /// </summary>
    internal static class Backdrop
    {
        [DllImport("user32.dll")]
        private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);

        private const int FastestMs = 66;
        private const int SlowestMs = 400;

        private static readonly object Gate = new object();
        private static readonly AutoResetEvent Changed = new AutoResetEvent(false);
        private static Rectangle _region;
        private static Size _size;
        private static bool _on;
        private static Thread _thread;

        public static void Set(string args, Action<string> send)
        {
            string[] parts = args.Split(' ');
            var n = new int[6];
            bool on = parts.Length == 6;
            for (int i = 0; on && i < 6; i++)
            {
                on = int.TryParse(parts[i], NumberStyles.Integer, CultureInfo.InvariantCulture, out n[i]);
            }
            on = on && n[2] > 0 && n[3] > 0 && n[4] > 0 && n[5] > 0 && n[2] <= 8192 && n[3] <= 8192 && n[4] <= 4096 && n[5] <= 4096;
            lock (Gate)
            {
                _on = on;
                if (on)
                {
                    _region = new Rectangle(n[0], n[1], n[2], n[3]);
                    _size = new Size(n[4], n[5]);
                }
                if (on && _thread == null)
                {
                    _thread = new Thread(() => Loop(send)) { IsBackground = true, Priority = ThreadPriority.BelowNormal };
                    _thread.Start();
                }
            }
            Changed.Set();
        }

        private static void Loop(Action<string> send)
        {
            // Real pixels on scaled displays
            try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }

            int wait = FastestMs;
            ulong lastHash = 0;
            while (true)
            {
                Rectangle region;
                Size size;
                bool on;
                lock (Gate) { region = _region; size = _size; on = _on; }
                if (!on)
                {
                    lastHash = 0;
                    Changed.WaitOne();
                    continue;
                }
                try
                {
                    string jpeg = Grab(region, size, ref lastHash);
                    if (jpeg != null)
                    {
                        send("{\"type\":\"BACKDROP\",\"jpeg\":\"" + jpeg + "\"}");
                        wait = FastestMs;
                    }
                    else
                    {
                        wait = Math.Min(SlowestMs, wait + wait / 2);
                    }
                }
                catch
                {
                    // The secure desktop (lock screen, admin prompts) can't be read; try again later
                    wait = SlowestMs;
                }
                if (Changed.WaitOne(wait))
                {
                    wait = FastestMs;
                    lastHash = 0;
                }
            }
        }

        /// <summary>Returns null when nothing changed since the last picture.</summary>
        private static string Grab(Rectangle region, Size size, ref ulong lastHash)
        {
            using (var shot = new Bitmap(region.Width, region.Height, PixelFormat.Format32bppRgb))
            {
                using (var g = Graphics.FromImage(shot))
                {
                    g.CopyFromScreen(region.Location, Point.Empty, region.Size, CopyPixelOperation.SourceCopy);
                }
                ulong hash = Hash(shot);
                if (hash == lastHash) return null;
                lastHash = hash;

                using (var small = new Bitmap(size.Width, size.Height, PixelFormat.Format24bppRgb))
                {
                    using (var g = Graphics.FromImage(small))
                    {
                        g.InterpolationMode = InterpolationMode.Bilinear;
                        g.CompositingMode = CompositingMode.SourceCopy;
                        g.DrawImage(shot, new Rectangle(Point.Empty, size));
                    }
                    using (var ms = new MemoryStream())
                    {
                        small.Save(ms, ImageFormat.Jpeg);
                        return Convert.ToBase64String(ms.GetBuffer(), 0, (int)ms.Length);
                    }
                }
            }
        }

        private static ulong Hash(Bitmap bmp)
        {
            var data = bmp.LockBits(new Rectangle(0, 0, bmp.Width, bmp.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
            try
            {
                var row = new long[bmp.Width / 2];
                ulong hash = 14695981039346656037UL;
                for (int y = 0; y < bmp.Height; y++)
                {
                    Marshal.Copy(new IntPtr(data.Scan0.ToInt64() + (long)y * data.Stride), row, 0, row.Length);
                    for (int x = 0; x < row.Length; x++) hash = (hash ^ (ulong)row[x]) * 1099511628211UL;
                }
                return hash == 0 ? 1 : hash;
            }
            finally
            {
                bmp.UnlockBits(data);
            }
        }
    }

    [ComImport]
    [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    internal class MMDeviceEnumeratorComObject { }

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDeviceEnumerator
    {
        int NotImpl1();
        [PreserveSig]
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IMMDevice
    {
        [PreserveSig]
        int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    }

    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IAudioEndpointVolume
    {
        int RegisterControlChangeNotify(IntPtr pNotify);
        int UnregisterControlChangeNotify(IntPtr pNotify);
        int GetChannelCount(out uint pnChannelCount);
        int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
        int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
        int GetMasterVolumeLevel(out float pfLevelDB);
        int GetMasterVolumeLevelScalar(out float pfLevel);
        int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);
        int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);
        int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
        int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
    }

    internal static class SystemAudio
    {
        private static readonly Guid IID_IAudioEndpointVolume = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
        private static Guid _eventCtx = Guid.Empty;

        private static IAudioEndpointVolume GetEndpoint()
        {
            var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
            IMMDevice device;
            // eRender = 0, eMultimedia = 1
            int hr = enumerator.GetDefaultAudioEndpoint(0, 1, out device);
            if (hr != 0 || device == null) return null;

            object epObj;
            Guid iid = IID_IAudioEndpointVolume;
            hr = device.Activate(ref iid, 23, IntPtr.Zero, out epObj);
            Marshal.ReleaseComObject(device);
            Marshal.ReleaseComObject(enumerator);
            return hr == 0 ? (epObj as IAudioEndpointVolume) : null;
        }

        public static void GetState(out float volume, out bool muted)
        {
            volume = 1.0f;
            muted = false;
            try
            {
                var ep = GetEndpoint();
                if (ep != null)
                {
                    float rawVol;
                    bool rawMute;
                    int hrVol = ep.GetMasterVolumeLevelScalar(out rawVol);
                    int hrMute = ep.GetMute(out rawMute);
                    if (hrVol == 0 && !float.IsNaN(rawVol) && !float.IsInfinity(rawVol))
                    {
                        volume = Math.Max(0f, Math.Min(1f, rawVol));
                    }
                    if (hrMute == 0)
                    {
                        muted = rawMute;
                    }
                    Marshal.ReleaseComObject(ep);
                }
            }
            catch { }
        }

        public static void SetVolume(float level)
        {
            float clamped = Math.Max(0f, Math.Min(1f, level));
            try
            {
                var ep = GetEndpoint();
                if (ep != null)
                {
                    ep.SetMasterVolumeLevelScalar(clamped, ref _eventCtx);
                    if (clamped > 0.005f) ep.SetMute(false, ref _eventCtx);
                    Marshal.ReleaseComObject(ep);
                }
            }
            catch { }
        }

        public static void ToggleMute()
        {
            try
            {
                var ep = GetEndpoint();
                if (ep != null)
                {
                    bool cur;
                    ep.GetMute(out cur);
                    ep.SetMute(!cur, ref _eventCtx);
                    Marshal.ReleaseComObject(ep);
                }
            }
            catch { }
        }
    }

    #endregion

    internal static class Program
    {
        private static readonly object OutLock = new object();
        private static readonly object SessionLock = new object();
        private static readonly AutoResetEvent WakeEvent = new AutoResetEvent(false);
        private static GlobalSystemMediaTransportControlsSessionManager _sessionMgr;
        private static GlobalSystemMediaTransportControlsSession _hookedSession;
        private static volatile bool _running = true;
        private static volatile bool _smtcEventPending = true;
        private static string _lastThumbKey = "";
        private static string _lastThumbDataUri = "";
        private static readonly object SnapshotLock = new object();
        // Windows names a new song first and swaps its cover a moment later
        private static readonly long CoverSettleTicks = TimeSpan.FromSeconds(5).Ticks;
        private static long _coverUntilTicks;
        private const int CoverSize = 300;

        private static void OnSmtcSessionChanged(GlobalSystemMediaTransportControlsSessionManager sender, CurrentSessionChangedEventArgs args)
        {
            BindActiveSessionEvents();
            _smtcEventPending = true;
            WakeEvent.Set();
        }

        private static void OnSmtcPlaybackInfoChanged(GlobalSystemMediaTransportControlsSession sender, PlaybackInfoChangedEventArgs args)
        {
            _smtcEventPending = true;
            WakeEvent.Set();
        }

        private static void OnSmtcMediaPropertiesChanged(GlobalSystemMediaTransportControlsSession sender, MediaPropertiesChangedEventArgs args)
        {
            _smtcEventPending = true;
            WakeEvent.Set();
        }

        private static void OnSmtcTimelineChanged(GlobalSystemMediaTransportControlsSession sender, TimelinePropertiesChangedEventArgs args)
        {
            _smtcEventPending = true;
            WakeEvent.Set();
        }

        private static void BindActiveSessionEvents()
        {
            lock (SessionLock)
            {
                try
                {
                    if (_hookedSession != null)
                    {
                        try { _hookedSession.PlaybackInfoChanged -= OnSmtcPlaybackInfoChanged; } catch { }
                        try { _hookedSession.MediaPropertiesChanged -= OnSmtcMediaPropertiesChanged; } catch { }
                        try { _hookedSession.TimelinePropertiesChanged -= OnSmtcTimelineChanged; } catch { }
                        _hookedSession = null;
                    }
                    if (_sessionMgr == null) return;
                    var session = _sessionMgr.GetCurrentSession();
                    if (session != null)
                    {
                        session.PlaybackInfoChanged += OnSmtcPlaybackInfoChanged;
                        session.MediaPropertiesChanged += OnSmtcMediaPropertiesChanged;
                        session.TimelinePropertiesChanged += OnSmtcTimelineChanged;
                        _hookedSession = session;
                    }
                }
                catch { }
            }
        }

        private static T AwaitWinRt<T>(IAsyncOperation<T> op, int timeoutMs = 4000)
        {
            if (op == null) return default(T);
            using (var done = new ManualResetEventSlim(false))
            {
                op.Completed = (info, status) => done.Set();
                if (op.Status == AsyncStatus.Started)
                {
                    done.Wait(timeoutMs);
                }
                if (op.Status == AsyncStatus.Completed)
                {
                    return op.GetResults();
                }
                return default(T);
            }
        }

        private static void Main()
        {
            Console.OutputEncoding = Encoding.UTF8;
            Console.InputEncoding = Encoding.UTF8;

            try
            {
                _sessionMgr = AwaitWinRt(GlobalSystemMediaTransportControlsSessionManager.RequestAsync());
                if (_sessionMgr != null)
                {
                    _sessionMgr.CurrentSessionChanged += OnSmtcSessionChanged;
                    BindActiveSessionEvents();
                }
            }
            catch
            {
                _sessionMgr = null;
            }

            var cmdThread = new Thread(CommandLoop) { IsBackground = true };
            cmdThread.Start();

            string lastAudioKey = "";
            string lastMediaKey = "";
            long lastEmitTicks = 0;

            while (_running)
            {
                try
                {
                    float vol;
                    bool muted;
                    SystemAudio.GetState(out vol, out muted);
                    string audioKey = string.Format(CultureInfo.InvariantCulture, "{0}|{1}", Math.Round(vol * 100), muted ? 1 : 0);
                    if (audioKey != lastAudioKey)
                    {
                        lastAudioKey = audioKey;
                        EmitJson(string.Format(
                            CultureInfo.InvariantCulture,
                            "{{\"type\":\"AUDIO_STATE\",\"volume\":{0:F3},\"muted\":{1}}}",
                            vol,
                            muted ? "true" : "false"
                        ));
                    }

                    bool forceSmtc = _smtcEventPending;
                    _smtcEventPending = false;
                    EmitSmtcSnapshot(forceSmtc, ref lastMediaKey, ref lastEmitTicks);
                }
                catch { }

                WakeEvent.WaitOne(400);
            }
        }

        private static void EmitSmtcSnapshot(bool force, ref string lastMediaKey, ref long lastEmitTicks)
        {
            // The command thread and the main loop both report
            lock (SnapshotLock) EmitSmtcSnapshotLocked(force, ref lastMediaKey, ref lastEmitTicks);
        }

        private static void EmitSmtcSnapshotLocked(bool force, ref string lastMediaKey, ref long lastEmitTicks)
        {
            if (_sessionMgr == null) return;
            var session = _sessionMgr.GetCurrentSession();
            if (session == null)
            {
                if (lastMediaKey != "NONE")
                {
                    lastMediaKey = "NONE";
                    EmitJson("{\"type\":\"SMTC_STATE\",\"active\":false}");
                }
                return;
            }

            string appId = session.SourceAppUserModelId ?? "";
            var props = AwaitWinRt(session.TryGetMediaPropertiesAsync());
            var playback = session.GetPlaybackInfo();
            var timeline = session.GetTimelineProperties();

            string title = props != null ? (props.Title ?? "").Trim() : "";
            string artist = props != null ? (props.Artist ?? "").Trim() : "";
            string album = props != null ? (props.AlbumTitle ?? "").Trim() : "";

            if (string.IsNullOrEmpty(title))
            {
                if (lastMediaKey != "NONE")
                {
                    lastMediaKey = "NONE";
                    EmitJson("{\"type\":\"SMTC_STATE\",\"active\":false}");
                }
                return;
            }

            bool isPlaying = playback != null && playback.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
            double rate = playback != null && playback.PlaybackRate.HasValue && playback.PlaybackRate.Value > 0
                ? playback.PlaybackRate.Value
                : 1.0;

            long durationMs = timeline != null ? Math.Max(0, (long)(timeline.EndTime - timeline.StartTime).TotalMilliseconds) : 0;
            long posMs = 0;
            if (timeline != null)
            {
                posMs = (long)(timeline.Position - timeline.StartTime).TotalMilliseconds;
                if (isPlaying && timeline.LastUpdatedTime.Year > 2000)
                {
                    double elapsedMs = (DateTimeOffset.UtcNow - timeline.LastUpdatedTime).TotalMilliseconds * rate;
                    if (elapsedMs > 0 && elapsedMs < 600000)
                    {
                        posMs += (long)elapsedMs;
                    }
                }
                if (durationMs > 0) posMs = Math.Min(durationMs, Math.Max(0, posMs));
                else posMs = Math.Max(0, posMs);
            }

            string trackKey = title + "|" + artist;
            long nowTicks = DateTime.UtcNow.Ticks;
            if (trackKey != _lastThumbKey)
            {
                _lastThumbKey = trackKey;
                _coverUntilTicks = nowTicks + CoverSettleTicks;
            }
            bool settling = nowTicks < _coverUntilTicks;
            if (settling || force)
            {
                string cover = ReadThumbnailDataUri(props != null ? props.Thumbnail : null);
                // Later on, a failed read keeps the cover that is already there
                if (settling || cover.Length > 0) _lastThumbDataUri = cover;
            }

            string mediaKey = string.Format("{0}|{1}|{2}|{3}|{4}", appId, trackKey, isPlaying, durationMs, _lastThumbDataUri.GetHashCode());
            if (!force && mediaKey == lastMediaKey && !isPlaying) return;
            if (!force && mediaKey == lastMediaKey && (nowTicks - lastEmitTicks) < TimeSpan.FromMilliseconds(850).Ticks) return;

            lastMediaKey = mediaKey;
            lastEmitTicks = nowTicks;

            var sb = new StringBuilder();
            sb.Append("{\"type\":\"SMTC_STATE\",\"active\":true");
            sb.AppendFormat(",\"sourceApp\":\"{0}\"", EscapeJson(appId));
            sb.AppendFormat(",\"title\":\"{0}\"", EscapeJson(title));
            sb.AppendFormat(",\"artist\":\"{0}\"", EscapeJson(artist));
            sb.AppendFormat(",\"album\":\"{0}\"", EscapeJson(album));
            sb.AppendFormat(",\"artworkUrl\":\"{0}\"", EscapeJson(_lastThumbDataUri));
            sb.AppendFormat(CultureInfo.InvariantCulture, ",\"durationMs\":{0}", durationMs);
            sb.AppendFormat(CultureInfo.InvariantCulture, ",\"positionMs\":{0}", posMs);
            sb.AppendFormat(",\"isPlaying\":{0}", isPlaying ? "true" : "false");
            sb.AppendFormat(CultureInfo.InvariantCulture, ",\"playbackRate\":{0:F2}", rate);
            sb.Append("}");
            EmitJson(sb.ToString());
        }

        /// <summary>The player shows covers small, and every report carries one.</summary>
        private static byte[] ShrinkCover(byte[] bytes)
        {
            using (var input = new MemoryStream(bytes))
            using (var full = Image.FromStream(input))
            {
                double scale = Math.Min(1.0, (double)CoverSize / Math.Max(full.Width, full.Height));
                int w = Math.Max(1, (int)Math.Round(full.Width * scale));
                int h = Math.Max(1, (int)Math.Round(full.Height * scale));
                using (var small = new Bitmap(w, h, PixelFormat.Format24bppRgb))
                using (var output = new MemoryStream())
                {
                    using (var g = Graphics.FromImage(small))
                    {
                        g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        g.DrawImage(full, new Rectangle(0, 0, w, h));
                    }
                    small.Save(output, ImageFormat.Jpeg);
                    return output.ToArray();
                }
            }
        }

        private static string ReadThumbnailDataUri(IRandomAccessStreamReference thumbRef)
        {
            if (thumbRef == null) return "";
            try
            {
                using (var stream = AwaitWinRt(thumbRef.OpenReadAsync()))
                {
                    if (stream == null || stream.Size == 0 || stream.Size > 8000000) return "";
                    uint size = (uint)stream.Size;
                    using (var input = stream.GetInputStreamAt(0))
                    using (var reader = new DataReader(input))
                    {
                        uint loaded = AwaitWinRt(reader.LoadAsync(size));
                        if (loaded == 0) return "";
                        byte[] bytes = new byte[loaded];
                        reader.ReadBytes(bytes);
                        return "data:image/jpeg;base64," + Convert.ToBase64String(ShrinkCover(bytes));
                    }
                }
            }
            catch
            {
                return "";
            }
        }

        private static void CommandLoop()
        {
            string line;
            while (_running && (line = Console.ReadLine()) != null)
            {
                string trimmed = line.Trim();
                if (trimmed.Length == 0) continue;

                try
                {
                    if (trimmed == "QUIT")
                    {
                        _running = false;
                        Environment.Exit(0);
                        return;
                    }
                    if (trimmed.StartsWith("BACKDROP "))
                    {
                        Backdrop.Set(trimmed.Substring(9), EmitJson);
                        continue;
                    }
                    if (trimmed.StartsWith("DISABLE_DWM_NC "))
                    {
                        long hwndVal;
                        if (long.TryParse(trimmed.Substring(15), NumberStyles.Integer, CultureInfo.InvariantCulture, out hwndVal))
                        {
                            DwmHelper.DisableNonClient(hwndVal);
                        }
                        continue;
                    }
                    if (trimmed == "TOGGLE_MUTE")
                    {
                        SystemAudio.ToggleMute();
                        float v; bool m;
                        SystemAudio.GetState(out v, out m);
                        EmitJson(string.Format(CultureInfo.InvariantCulture, "{{\"type\":\"AUDIO_STATE\",\"volume\":{0:F3},\"muted\":{1}}}", v, m ? "true" : "false"));
                        continue;
                    }
                    if (trimmed.StartsWith("SET_VOLUME "))
                    {
                        float v;
                        if (float.TryParse(trimmed.Substring(11), NumberStyles.Float, CultureInfo.InvariantCulture, out v))
                        {
                            SystemAudio.SetVolume(v);
                            float curV; bool curM;
                            SystemAudio.GetState(out curV, out curM);
                            EmitJson(string.Format(CultureInfo.InvariantCulture, "{{\"type\":\"AUDIO_STATE\",\"volume\":{0:F3},\"muted\":{1}}}", curV, curM ? "true" : "false"));
                        }
                        continue;
                    }

                    if (_sessionMgr == null) continue;
                    var session = _sessionMgr.GetCurrentSession();
                    if (session == null) continue;

                    if (trimmed == "TOGGLE_PLAY") AwaitWinRt(session.TryTogglePlayPauseAsync());
                    else if (trimmed == "NEXT") AwaitWinRt(session.TrySkipNextAsync());
                    else if (trimmed == "PREV") AwaitWinRt(session.TrySkipPreviousAsync());
                    else if (trimmed == "SHUFFLE")
                    {
                        var info = session.GetPlaybackInfo();
                        bool cur = info != null && info.IsShuffleActive.HasValue && info.IsShuffleActive.Value;
                        AwaitWinRt(session.TryChangeShuffleActiveAsync(!cur));
                    }
                    else if (trimmed == "REPEAT")
                    {
                        var info = session.GetPlaybackInfo();
                        var cur = info != null && info.AutoRepeatMode.HasValue ? info.AutoRepeatMode.Value : Windows.Media.MediaPlaybackAutoRepeatMode.None;
                        var next = cur == Windows.Media.MediaPlaybackAutoRepeatMode.None
                            ? Windows.Media.MediaPlaybackAutoRepeatMode.List
                            : cur == Windows.Media.MediaPlaybackAutoRepeatMode.List
                                ? Windows.Media.MediaPlaybackAutoRepeatMode.Track
                                : Windows.Media.MediaPlaybackAutoRepeatMode.None;
                        AwaitWinRt(session.TryChangeAutoRepeatModeAsync(next));
                    }
                    else if (trimmed.StartsWith("SEEK_MS "))
                    {
                        long ms;
                        if (long.TryParse(trimmed.Substring(8), NumberStyles.Integer, CultureInfo.InvariantCulture, out ms))
                        {
                            var tl = session.GetTimelineProperties();
                            long startTicks = tl != null ? tl.StartTime.Ticks : 0;
                            AwaitWinRt(session.TryChangePlaybackPositionAsync(startTicks + ms * TimeSpan.TicksPerMillisecond));
                        }
                    }

                    Thread.Sleep(140);
                    string k = ""; long t = 0;
                    EmitSmtcSnapshot(true, ref k, ref t);
                    Thread.Sleep(240);
                    EmitSmtcSnapshot(true, ref k, ref t);
                }
                catch { }
            }
            _running = false;
        }

        private static void EmitJson(string json)
        {
            lock (OutLock)
            {
                Console.WriteLine(json);
                Console.Out.Flush();
            }
        }

        private static string EscapeJson(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            var sb = new StringBuilder(s.Length);
            foreach (char c in s)
            {
                switch (c)
                {
                    case '\\': sb.Append("\\\\"); break;
                    case '"': sb.Append("\\\""); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < ' ') sb.AppendFormat("\\u{0:X4}", (int)c);
                        else sb.Append(c);
                        break;
                }
            }
            return sb.ToString();
        }
    }
}
