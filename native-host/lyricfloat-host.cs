using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Reflection;
using System.Text;
using System.Threading;

namespace LyricFloatHost
{
    internal static class Program
    {
        private const string PipeName = "lyricfloat-ipc";
        private const int MaxFrameBytes = 65536;

        private static readonly object StdoutLock = new object();
        private static readonly object PipeLock = new object();

        private static NamedPipeClientStream _pipe;
        private static bool _pipeConnected;
        private static string _latestPendingJson;
        private static long _lastAutoLaunchTicks;
        private static volatile bool _running = true;

        private static void Main()
        {
            var stdinThread = new Thread(ReadChromeStdinLoop) { IsBackground = true };
            stdinThread.Start();

            ConnectAndPumpPipeLoop();
        }

        private static void SendToChrome(string json)
        {
            try
            {
                byte[] payload = Encoding.UTF8.GetBytes(json);
                byte[] header = BitConverter.GetBytes((uint)payload.Length);
                if (!BitConverter.IsLittleEndian) Array.Reverse(header);

                lock (StdoutLock)
                {
                    Stream stdout = Console.OpenStandardOutput();
                    stdout.Write(header, 0, 4);
                    stdout.Write(payload, 0, payload.Length);
                    stdout.Flush();
                }
            }
            catch
            {
                // Ignore broken stdout when Chrome closes
            }
        }

        private static void TryAutoLaunchDesktopApp(bool force)
        {
            long nowTicks = DateTime.UtcNow.Ticks;
            if (!force && (nowTicks - Interlocked.Read(ref _lastAutoLaunchTicks)) < TimeSpan.FromSeconds(25).Ticks)
            {
                return;
            }
            Interlocked.Exchange(ref _lastAutoLaunchTicks, nowTicks);

            try
            {
                string hostDir = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location) ?? ".";
                string rootDir = Path.GetFullPath(Path.Combine(hostDir, ".."));
                string appRootDir = Path.GetFullPath(Path.Combine(hostDir, "..", ".."));
                string localProg = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Programs", "LyricFloat", "LyricFloat.exe");

                string[] candidates = new[]
                {
                    Path.Combine(hostDir, "LyricFloat.exe"),
                    Path.Combine(appRootDir, "LyricFloat.exe"),
                    localProg,
                    Path.Combine(rootDir, "LyricFloat.exe"),
                    Path.Combine(rootDir, "release", "dist", "win-unpacked", "LyricFloat.exe"),
                    Path.Combine(rootDir, "release", "LyricFloat-win32-x64", "LyricFloat.exe")
                };

                foreach (string exe in candidates)
                {
                    if (File.Exists(exe))
                    {
                        Process.Start(new ProcessStartInfo
                        {
                            FileName = exe,
                            WorkingDirectory = Path.GetDirectoryName(exe),
                            UseShellExecute = true
                        });
                        return;
                    }
                }

                string devElectron = Path.Combine(rootDir, "desktop", "node_modules", "electron", "dist", "electron.exe");
                string devApp = Path.Combine(rootDir, "desktop");
                if (File.Exists(devElectron))
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = devElectron,
                        Arguments = "\"" + devApp + "\"",
                        WorkingDirectory = devApp,
                        UseShellExecute = false
                    });
                }
            }
            catch
            {
                // Ignore launch failure
            }
        }

        private static void WriteOrQueuePipe(string json)
        {
            NamedPipeClientStream pipeRef = null;
            lock (PipeLock)
            {
                if (_pipeConnected && _pipe != null && _pipe.IsConnected)
                {
                    pipeRef = _pipe;
                }
                else
                {
                    _latestPendingJson = json;
                }
            }

            if (pipeRef != null)
            {
                try
                {
                    byte[] data = Encoding.UTF8.GetBytes(json + "\n");
                    var asyncWrite = pipeRef.BeginWrite(data, 0, data.Length, null, null);
                    pipeRef.EndWrite(asyncWrite);
                    return;
                }
                catch
                {
                    lock (PipeLock)
                    {
                        _pipeConnected = false;
                        _latestPendingJson = json;
                    }
                }
            }

            if (json.Contains("\"isPlaying\":true"))
            {
                TryAutoLaunchDesktopApp(false);
            }
        }

        private static void ReadChromeStdinLoop()
        {
            Stream stdin = Console.OpenStandardInput();
            byte[] lenBuf = new byte[4];

            while (_running)
            {
                if (!ReadExact(stdin, lenBuf, 4))
                {
                    _running = false;
                    Environment.Exit(0);
                    return;
                }

                if (!BitConverter.IsLittleEndian) Array.Reverse(lenBuf);
                uint msgLen = BitConverter.ToUInt32(lenBuf, 0);
                if (msgLen == 0 || msgLen > MaxFrameBytes)
                {
                    SendToChrome("{\"v\":1,\"type\":\"HOST_ERROR\",\"error\":\"Invalid frame length\"}");
                    _running = false;
                    Environment.Exit(1);
                    return;
                }

                byte[] body = new byte[msgLen];
                if (!ReadExact(stdin, body, (int)msgLen))
                {
                    _running = false;
                    Environment.Exit(0);
                    return;
                }

                string json = Encoding.UTF8.GetString(body);
                if (json.Contains("\"LAUNCH_APP\""))
                {
                    TryAutoLaunchDesktopApp(true);
                    continue;
                }
                WriteOrQueuePipe(json);
            }
        }

        private static bool ReadExact(Stream s, byte[] buf, int count)
        {
            int offset = 0;
            while (offset < count)
            {
                int n = s.Read(buf, offset, count - offset);
                if (n <= 0) return false;
                offset += n;
            }
            return true;
        }

        private static void ConnectAndPumpPipeLoop()
        {
            int backoffMs = 1000;
            while (_running)
            {
                try
                {
                    using (var client = new NamedPipeClientStream(".", PipeName, PipeDirection.InOut, PipeOptions.Asynchronous))
                    {
                        client.Connect(1500);
                        backoffMs = 1000;

                        string pending = null;
                        lock (PipeLock)
                        {
                            _pipe = client;
                            _pipeConnected = true;
                            pending = _latestPendingJson;
                            _latestPendingJson = null;
                        }

                        SendToChrome("{\"v\":1,\"type\":\"HOST_STATUS\",\"electronConnected\":true}");

                        if (!string.IsNullOrEmpty(pending))
                        {
                            WriteOrQueuePipe(pending);
                        }

                        byte[] readBuf = new byte[4096];
                        var lineBuf = new StringBuilder();
                        while (_running && client.IsConnected)
                        {
                            var ar = client.BeginRead(readBuf, 0, readBuf.Length, null, null);
                            int bytesRead = client.EndRead(ar);
                            if (bytesRead <= 0) break;

                            string chunk = Encoding.UTF8.GetString(readBuf, 0, bytesRead);
                            lineBuf.Append(chunk);
                            string current = lineBuf.ToString();
                            int nl;
                            int start = 0;
                            while ((nl = current.IndexOf('\n', start)) >= 0)
                            {
                                string line = current.Substring(start, nl - start).Trim();
                                start = nl + 1;
                                if (line.Length > 0) SendToChrome(line);
                            }
                            if (start > 0)
                            {
                                lineBuf.Clear();
                                if (start < current.Length) lineBuf.Append(current.Substring(start));
                            }
                        }
                    }
                }
                catch
                {
                    // Pipe unavailable; retry with capped backoff
                }
                finally
                {
                    bool wasConnected;
                    lock (PipeLock)
                    {
                        wasConnected = _pipeConnected;
                        _pipeConnected = false;
                        _pipe = null;
                    }
                    if (wasConnected)
                    {
                        SendToChrome("{\"v\":1,\"type\":\"HOST_STATUS\",\"electronConnected\":false}");
                    }
                }

                if (!_running) break;
                Thread.Sleep(backoffMs);
                backoffMs = Math.Min(5000, (int)(backoffMs * 1.4));
            }
        }
    }
}
