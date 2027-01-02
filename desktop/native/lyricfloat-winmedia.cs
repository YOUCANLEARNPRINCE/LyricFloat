using System;
using System.Collections.Generic;
using System.Diagnostics;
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
    /// <summary>
    /// Takes pictures of the screen with some windows left out, through Windows' own magnifier.
    /// Only the thread that made it may use it. It works at one size: Windows waits for the
    /// screen to redraw when a magnifier changes size, so MagnifierSet keeps one per size.
    /// </summary>
    internal sealed class Magnifier : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct RECT { public int Left, Top, Right, Bottom; }

        [StructLayout(LayoutKind.Sequential)]
        private struct MAGIMAGEHEADER
        {
            public uint Width, Height;
            public Guid Format;
            public uint Stride, Offset;
            public UIntPtr Size;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MSG { public IntPtr Hwnd; public uint Message; public IntPtr WParam, LParam; public uint Time; public int X, Y; }

        [UnmanagedFunctionPointer(CallingConvention.Winapi)]
        private delegate bool ImageCallback(IntPtr hwnd, IntPtr src, MAGIMAGEHEADER srcHeader, IntPtr dst, MAGIMAGEHEADER dstHeader, RECT unclipped, RECT clipped, IntPtr dirty);

        [DllImport("Magnification.dll")]
        private static extern bool MagInitialize();
        [DllImport("Magnification.dll")]
        private static extern bool MagSetWindowSource(IntPtr hwnd, RECT source);
        [DllImport("Magnification.dll")]
        private static extern bool MagSetWindowFilterList(IntPtr hwnd, uint mode, int count, IntPtr[] windows);
        [DllImport("Magnification.dll")]
        private static extern bool MagSetImageScalingCallback(IntPtr hwnd, ImageCallback callback);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr CreateWindowExW(uint exStyle, string className, string name, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
        [DllImport("user32.dll")]
        private static extern bool DestroyWindow(IntPtr hwnd);
        [DllImport("user32.dll")]
        private static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint key, byte alpha, uint flags);
        [DllImport("user32.dll")]
        private static extern bool PeekMessageW(out MSG msg, IntPtr hwnd, uint min, uint max, uint remove);
        [DllImport("user32.dll")]
        private static extern IntPtr DispatchMessageW(ref MSG msg);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr GetModuleHandleW(string name);

        // Started once and kept: ending it for one magnifier stops Windows from making new ones
        private static bool _started;
        private readonly IntPtr _host;
        private readonly IntPtr _view;
        // Windows calls this later, so it must not be collected
        private readonly ImageCallback _callback;
        private readonly Size _size;
        private Size _wanted;
        private Bitmap _shot;

        public IntPtr[] LeftOut { get; private set; }

        public Magnifier(Size size)
        {
            _size = size;
            if (!_started && !MagInitialize()) throw new InvalidOperationException("MagInitialize");
            _started = true;
            IntPtr instance = GetModuleHandleW(null);
            // Layered, tool window, transparent to the mouse, never active. It is never shown
            _host = CreateWindowExW(0x080800A0, "Static", "", 0x80000000, 0, 0, size.Width, size.Height, IntPtr.Zero, IntPtr.Zero, instance, IntPtr.Zero);
            SetLayeredWindowAttributes(_host, 0, 255, 2);
            _view = CreateWindowExW(0, "Magnifier", "", 0x50000000, 0, 0, size.Width, size.Height, _host, IntPtr.Zero, instance, IntPtr.Zero);
            _callback = OnImage;
            if (_view == IntPtr.Zero || !MagSetImageScalingCallback(_view, _callback))
            {
                Dispose();
                throw new InvalidOperationException("Magnifier");
            }
        }

        public void LeaveOut(IntPtr[] windows, Rectangle region)
        {
            if (!MagSetWindowFilterList(_view, 0 /* MW_FILTERMODE_EXCLUDE */, windows.Length, windows))
            {
                throw new InvalidOperationException("MagSetWindowFilterList");
            }
            LeftOut = windows;
            // The first two pictures after a change can still have the old list or place
            for (int i = 0; i < 2; i++) using (Take(region)) { }
        }

        /// <summary>region: real pixels, no larger than this magnifier. Returns null when Windows gave no picture.</summary>
        public Bitmap Take(Rectangle region)
        {
            _wanted = region.Size;
            _shot = null;
            bool ok = MagSetWindowSource(_view, new RECT { Left = region.Left, Top = region.Top, Right = region.Left + _size.Width, Bottom = region.Top + _size.Height });
            MSG msg;
            while (PeekMessageW(out msg, IntPtr.Zero, 0, 0, 1)) DispatchMessageW(ref msg);
            Bitmap shot = _shot;
            _shot = null;
            if (shot != null && (!ok || shot.Size != region.Size))
            {
                shot.Dispose();
                return null;
            }
            return shot;
        }

        private bool OnImage(IntPtr hwnd, IntPtr src, MAGIMAGEHEADER header, IntPtr dst, MAGIMAGEHEADER dstHeader, RECT unclipped, RECT clipped, IntPtr dirty)
        {
            try
            {
                int w = Math.Min(_wanted.Width, (int)header.Width);
                int h = Math.Min(_wanted.Height, (int)header.Height);
                if (_shot != null) _shot.Dispose();
                _shot = new Bitmap(w, h, PixelFormat.Format32bppRgb);
                var data = _shot.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
                var row = new byte[w * 4];
                for (int y = 0; y < h; y++)
                {
                    Marshal.Copy(new IntPtr(src.ToInt64() + header.Offset + (long)y * header.Stride), row, 0, row.Length);
                    Marshal.Copy(row, 0, new IntPtr(data.Scan0.ToInt64() + (long)y * data.Stride), row.Length);
                }
                _shot.UnlockBits(data);
            }
            catch
            {
                // An exception must not travel back into Windows; no picture is handled by the caller
                _shot = null;
            }
            return true;
        }

        public void Dispose()
        {
            DestroyWindow(_host);
        }
    }

    /// <summary>A magnifier for each size in use, so opening and closing the player never resizes one.</summary>
    internal sealed class MagnifierSet
    {
        private const int Most = 8;
        // Nearly equal sizes share one, as when a window is being resized
        private const int Step = 64;
        // Last used at the end
        private readonly List<KeyValuePair<Size, Magnifier>> _all = new List<KeyValuePair<Size, Magnifier>>();

        public Bitmap Take(Rectangle region, IntPtr[] leaveOut)
        {
            var size = new Size((region.Width + Step - 1) / Step * Step, (region.Height + Step - 1) / Step * Step);
            int at = _all.FindIndex(entry => entry.Key == size);
            KeyValuePair<Size, Magnifier> found;
            if (at >= 0)
            {
                found = _all[at];
                _all.RemoveAt(at);
            }
            else
            {
                if (_all.Count >= Most)
                {
                    _all[0].Value.Dispose();
                    _all.RemoveAt(0);
                }
                found = new KeyValuePair<Size, Magnifier>(size, new Magnifier(size));
            }
            _all.Add(found);
            if (found.Value.LeftOut != leaveOut) found.Value.LeaveOut(leaveOut, region);
            return found.Value.Take(region);
        }
    }

    /// <summary>
    /// Photographs the parts of the screen behind LyricFloat's windows, one slot per window. Only
    /// pictures that differ from the last one are sent, and a screen that stays still is looked at
    /// less and less often.
    /// </summary>
    internal static class Backdrop
    {
        [DllImport("user32.dll")]
        private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);

        private const int SlowestMs = 400;
        private const int RetryMs = 1000;

        private sealed class Slot
        {
            public string Name;
            public Rectangle Region;
            public Size Size;
            public int EveryMs;
            public int Wait;
            public long DueAt;
            public ulong LastHash;
        }

        private static readonly object Gate = new object();
        private static readonly AutoResetEvent Changed = new AutoResetEvent(false);
        // Replaced, never changed, so the loop can go on with the slot it is photographing
        private static readonly Dictionary<string, Slot> Slots = new Dictionary<string, Slot>();
        private static IntPtr[] _leaveOut = new IntPtr[0];
        private static Thread _thread;
        private static readonly Stopwatch Clock = Stopwatch.StartNew();
        private static long _pausedUntil;

        /// <summary>Takes no pictures for this many milliseconds, so the glass can move undisturbed.</summary>
        public static void Pause(string args)
        {
            int ms;
            if (!int.TryParse(args, NumberStyles.Integer, CultureInfo.InvariantCulture, out ms)) return;
            lock (Gate) { _pausedUntil = Clock.ElapsedMilliseconds + Math.Max(0, Math.Min(2000, ms)); }
        }

        /// <summary>"name x y w h pictureW pictureH everyMs" starts a slot, "name OFF" ends it.</summary>
        public static void Set(string args, Action<string> send)
        {
            string[] parts = args.Split(' ');
            string name = parts[0];
            foreach (char c in name)
            {
                if (!char.IsLetter(c)) return;
            }
            var n = new int[7];
            bool on = parts.Length == 8;
            for (int i = 0; on && i < 7; i++)
            {
                on = int.TryParse(parts[i + 1], NumberStyles.Integer, CultureInfo.InvariantCulture, out n[i]);
            }
            on = on && n[2] > 0 && n[3] > 0 && n[4] > 0 && n[5] > 0 && n[2] <= 8192 && n[3] <= 8192 && n[4] <= 4096 && n[5] <= 4096;
            lock (Gate)
            {
                if (!on)
                {
                    Slots.Remove(name);
                    return;
                }
                int every = Math.Max(33, Math.Min(SlowestMs, n[6]));
                Slots[name] = new Slot
                {
                    Name = name,
                    Region = new Rectangle(n[0], n[1], n[2], n[3]),
                    Size = new Size(n[4], n[5]),
                    EveryMs = every,
                    Wait = every
                };
                if (_thread == null)
                {
                    _thread = new Thread(() => Loop(send)) { IsBackground = true, Priority = ThreadPriority.BelowNormal };
                    _thread.Start();
                }
            }
            Changed.Set();
        }

        /// <summary>Window handles that must not be in the pictures. None: Windows leaves our windows out by itself.</summary>
        public static void LeaveOut(string args)
        {
            var handles = new List<IntPtr>();
            foreach (string part in args.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries))
            {
                long value;
                if (long.TryParse(part, NumberStyles.Integer, CultureInfo.InvariantCulture, out value)) handles.Add(new IntPtr(value));
            }
            lock (Gate) { _leaveOut = handles.ToArray(); }
            Changed.Set();
        }

        private static void Loop(Action<string> send)
        {
            // Real pixels on scaled displays
            try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }

            var magnifiers = new MagnifierSet();
            bool reported = false;
            while (true)
            {
                Slot next = null;
                IntPtr[] leaveOut;
                long pausedUntil;
                lock (Gate)
                {
                    foreach (Slot slot in Slots.Values)
                    {
                        if (next == null || slot.DueAt < next.DueAt) next = slot;
                    }
                    leaveOut = _leaveOut;
                    pausedUntil = _pausedUntil;
                }
                if (next == null)
                {
                    Changed.WaitOne();
                    continue;
                }
                long early = Math.Max(next.DueAt, pausedUntil) - Clock.ElapsedMilliseconds;
                if (early > 0)
                {
                    // Looks again at who is first when something changes meanwhile
                    Changed.WaitOne((int)early);
                    continue;
                }
                try
                {
                    string jpeg = Grab(magnifiers, leaveOut, next);
                    if (jpeg != null)
                    {
                        send("{\"type\":\"BACKDROP\",\"slot\":\"" + next.Name + "\",\"jpeg\":\"" + jpeg + "\"}");
                        next.Wait = next.EveryMs;
                    }
                    else
                    {
                        next.Wait = Math.Min(Math.Max(SlowestMs, next.EveryMs), next.Wait + next.Wait / 2);
                    }
                }
                catch (Exception e)
                {
                    // The secure desktop (lock screen, admin prompts) can't be read; try again later
                    next.Wait = RetryMs;
                    if (!reported)
                    {
                        reported = true;
                        Console.Error.WriteLine("backdrop: " + e.GetType().Name + " " + e.Message);
                    }
                }
                next.DueAt = Clock.ElapsedMilliseconds + next.Wait;
            }
        }

        private static Bitmap Shoot(MagnifierSet magnifiers, IntPtr[] leaveOut, Rectangle region)
        {
            if (leaveOut.Length > 0)
            {
                Bitmap taken = magnifiers.Take(region, leaveOut);
                if (taken == null) throw new InvalidOperationException("no picture");
                return taken;
            }
            var shot = new Bitmap(region.Width, region.Height, PixelFormat.Format32bppRgb);
            try
            {
                using (var g = Graphics.FromImage(shot))
                {
                    g.CopyFromScreen(region.Location, Point.Empty, region.Size, CopyPixelOperation.SourceCopy);
                }
                return shot;
            }
            catch
            {
                shot.Dispose();
                throw;
            }
        }

        /// <summary>Returns null when nothing changed since the last picture.</summary>
        private static string Grab(MagnifierSet magnifiers, IntPtr[] leaveOut, Slot slot)
        {
            using (Bitmap shot = Shoot(magnifiers, leaveOut, slot.Region))
            {
                ulong hash = Hash(shot);
                if (hash == slot.LastHash) return null;
                slot.LastHash = hash;

                using (var small = new Bitmap(slot.Size.Width, slot.Size.Height, PixelFormat.Format24bppRgb))
                {
                    using (var g = Graphics.FromImage(small))
                    {
                        g.InterpolationMode = InterpolationMode.Bilinear;
                        g.CompositingMode = CompositingMode.SourceCopy;
                        g.DrawImage(shot, new Rectangle(Point.Empty, slot.Size));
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

    #region Win32 CoreAudio COM Interop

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
                    if (trimmed.StartsWith("BACKDROP_PAUSE "))
                    {
                        Backdrop.Pause(trimmed.Substring(15));
                        continue;
                    }
                    if (trimmed.StartsWith("LEAVE_OUT"))
                    {
                        Backdrop.LeaveOut(trimmed.Substring(9));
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
