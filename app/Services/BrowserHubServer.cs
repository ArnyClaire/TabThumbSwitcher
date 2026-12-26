using System.Collections.Concurrent;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using TabThumbSwitcher.Models;

namespace TabThumbSwitcher.Services;

public sealed class BrowserHubServer : IDisposable
{
    public const int Port = 47891;
    private const string WsMagicGuid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    private const int MaxMessageBytes = 16 * 1024 * 1024;

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private sealed class ConnectedClient
    {
        public string ClientId { get; set; } = string.Empty;
        public string Browser { get; set; } = "edge";
        public int FocusedWindowId { get; set; } = -1;
        public long LastFocusTs { get; set; }
        public List<BrowserWindowDto> Windows { get; set; } = [];
        public ConcurrentDictionary<int, byte[]> Thumbnails { get; } = new();
        public ConcurrentDictionary<string, byte[]> Favicons { get; } = new();
        public required WebSocket Socket { get; init; }
        public SemaphoreSlim SendLock { get; } = new(1, 1);
    }

    private readonly ConcurrentDictionary<string, ConnectedClient> _clients = new();
    private readonly CancellationTokenSource _cts = new();
    private TcpListener? _listener;

    public event Action? ClientsChanged;
    public event Action<string, int, byte[]>? ThumbnailUpdated;

    public void Start()
    {
        _listener = new TcpListener(IPAddress.Loopback, Port);
        _listener.Start();
        _ = AcceptLoopAsync(_cts.Token);
    }

    public (int edgeCount, int chromeCount) GetConnectedSummary()
    {
        int edge = 0, chrome = 0;
        foreach (var c in _clients.Values)
        {
            if (c.Socket.State != WebSocketState.Open) continue;
            if (c.Browser == "edge") edge++;
            else chrome++;
        }
        return (edge, chrome);
    }

    public (int edgeProfiles, int chromeProfiles, int totalTabs, int totalThumbs) GetDetailedStats()
    {
        int edge = 0, chrome = 0, tabs = 0, thumbs = 0;
        foreach (var c in _clients.Values)
        {
            if (c.Socket.State != WebSocketState.Open) continue;
            if (c.Browser == "edge") edge++;
            else chrome++;
            foreach (var w in c.Windows) tabs += w.Tabs.Count;
            thumbs += c.Thumbnails.Count;
        }
        return (edge, chrome, tabs, thumbs);
    }

    public ResolvedBrowserWindow? GetBestWindowForPreview()
    {
        ConnectedClient? bestClient = null;
        BrowserWindowDto? bestWindow = null;
        long bestTs = long.MinValue;

        foreach (var client in _clients.Values)
        {
            if (client.Socket.State != WebSocketState.Open) continue;
            foreach (var win in client.Windows)
            {
                if (win.Tabs.Count == 0) continue;
                long score = client.LastFocusTs + (win.Focused ? 1_000_000 : 0) + win.Tabs.Count;
                if (score > bestTs)
                {
                    bestTs = score;
                    bestClient = client;
                    bestWindow = win;
                }
            }
        }

        if (bestClient is null || bestWindow is null) return null;
        return new ResolvedBrowserWindow
        {
            ClientId = bestClient.ClientId,
            Browser = bestClient.Browser,
            Window = bestWindow,
            Thumbnails = bestClient.Thumbnails,
            Favicons = bestClient.Favicons
        };
    }

    public ResolvedBrowserWindow? ResolveActiveWindow(string processName, string foregroundTitle, Win32Interop.RECT fgRect)
    {
        string targetBrowser = processName switch
        {
            "msedge" => "edge",
            "chrome" => "chrome",
            _ => string.Empty
        };
        if (string.IsNullOrEmpty(targetBrowser)) return null;

        ConnectedClient? bestClient = null;
        BrowserWindowDto? bestWindow = null;
        long bestScore = long.MinValue;

        foreach (var client in _clients.Values)
        {
            if (client.Socket.State != WebSocketState.Open) continue;
            if (!string.Equals(client.Browser, targetBrowser, StringComparison.OrdinalIgnoreCase)) continue;

            var windowsSnapshot = client.Windows;
            if (windowsSnapshot.Count == 0) continue;

            foreach (var win in windowsSnapshot)
            {
                if (win.Tabs.Count < 2) continue;

                long score = 0;

                // Strongest signal: active tab title (or its prefix if truncated) appears in foreground title
                if (!string.IsNullOrWhiteSpace(win.ActiveTitle) && !string.IsNullOrWhiteSpace(foregroundTitle))
                {
                    if (foregroundTitle.Contains(win.ActiveTitle, StringComparison.OrdinalIgnoreCase))
                    {
                        score += 10_000;
                    }
                    else if (win.ActiveTitle.Length > 24 &&
                             foregroundTitle.Contains(win.ActiveTitle[..24], StringComparison.OrdinalIgnoreCase))
                    {
                        score += 8_000;
                    }
                }

                if (win.Focused) score += 2_000;
                if (win.Id == client.FocusedWindowId) score += 1_000;

                // Bounds proximity check (accounts for DPI scaling)
                if (win.Width > 0 && win.Height > 0 && fgRect.Width > 0 && fgRect.Height > 0)
                {
                    double rx = (double)fgRect.Width / win.Width;
                    double ry = (double)fgRect.Height / win.Height;
                    if (rx >= 0.9 && rx <= 2.6 && Math.Abs(rx - ry) < 0.15)
                    {
                        score += 500;
                    }
                }

                // Tie-breaker: most recently focused browser profile
                score += (client.LastFocusTs / 1000) % 1000;

                if (score > bestScore)
                {
                    bestScore = score;
                    bestClient = client;
                    bestWindow = win;
                }
            }
        }

        if (bestClient is null || bestWindow is null) return null;

        return new ResolvedBrowserWindow
        {
            ClientId = bestClient.ClientId,
            Browser = bestClient.Browser,
            Window = bestWindow,
            Thumbnails = bestClient.Thumbnails,
            Favicons = bestClient.Favicons
        };
    }

    public async Task SendActivateTabAsync(string clientId, int windowId, int tabId)
    {
        if (!_clients.TryGetValue(clientId, out var client)) return;
        await SendJsonAsync(client, new { type = "activateTab", windowId, tabId });
    }

    public async Task SendCloseTabAsync(string clientId, int tabId)
    {
        if (!_clients.TryGetValue(clientId, out var client)) return;
        await SendJsonAsync(client, new { type = "closeTab", tabId });
    }

    public async Task RequestSyncAllAsync()
    {
        foreach (var client in _clients.Values)
        {
            await SendJsonAsync(client, new { type = "requestSync" });
        }
    }

    private async Task AcceptLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && _listener is not null)
        {
            try
            {
                var tcpClient = await _listener.AcceptTcpClientAsync(ct);
                tcpClient.NoDelay = true;
                _ = HandleTcpClientAsync(tcpClient, ct);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch
            {
                await Task.Delay(100, ct).ConfigureAwait(false);
            }
        }
    }

    private async Task HandleTcpClientAsync(TcpClient tcpClient, CancellationToken ct)
    {
        string? registeredKey = null;
        WebSocket? ws = null;

        try
        {
            using (tcpClient)
            await using (var stream = tcpClient.GetStream())
            {
                var headers = await ReadHttpHeadersAsync(stream, ct);
                if (headers is null || !headers.TryGetValue("sec-websocket-key", out string? wsKey) || string.IsNullOrWhiteSpace(wsKey))
                {
                    return;
                }

                // Security: only accept browser extensions or local non-browser clients (no arbitrary web origins)
                if (headers.TryGetValue("origin", out string? origin) && !string.IsNullOrWhiteSpace(origin))
                {
                    bool allowed = origin.StartsWith("chrome-extension://", StringComparison.OrdinalIgnoreCase) ||
                                   origin.StartsWith("extension://", StringComparison.OrdinalIgnoreCase) ||
                                   origin.StartsWith("moz-extension://", StringComparison.OrdinalIgnoreCase);
                    if (!allowed)
                    {
                        byte[] forbidden = Encoding.ASCII.GetBytes("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
                        await stream.WriteAsync(forbidden, ct);
                        return;
                    }
                }

                string acceptKey = Convert.ToBase64String(
                    SHA1.HashData(Encoding.UTF8.GetBytes(wsKey.Trim() + WsMagicGuid)));

                string handshakeResp =
                    "HTTP/1.1 101 Switching Protocols\r\n" +
                    "Upgrade: websocket\r\n" +
                    "Connection: Upgrade\r\n" +
                    $"Sec-WebSocket-Accept: {acceptKey}\r\n\r\n";

                await stream.WriteAsync(Encoding.ASCII.GetBytes(handshakeResp), ct);
                await stream.FlushAsync(ct);

                ws = WebSocket.CreateFromStream(stream, new WebSocketCreationOptions
                {
                    IsServer = true,
                    KeepAliveInterval = TimeSpan.FromSeconds(30)
                });

                string tempId = Guid.NewGuid().ToString("N");
                var client = new ConnectedClient { ClientId = tempId, Socket = ws };
                registeredKey = tempId;
                _clients[registeredKey] = client;

                await ReceiveLoopAsync(client, id =>
                {
                    if (registeredKey != id)
                    {
                        if (registeredKey is not null) _clients.TryRemove(registeredKey, out _);
                        client.ClientId = id;
                        registeredKey = id;
                        _clients[id] = client;
                        ClientsChanged?.Invoke();
                    }
                }, ct);
            }
        }
        catch
        {
            // Connection closed or reset
        }
        finally
        {
            if (registeredKey is not null)
            {
                if (_clients.TryGetValue(registeredKey, out var existing) && existing.Socket == ws)
                {
                    _clients.TryRemove(registeredKey, out _);
                }
            }
            ws?.Dispose();
            ClientsChanged?.Invoke();
        }
    }

    private static async Task<Dictionary<string, string>?> ReadHttpHeadersAsync(NetworkStream stream, CancellationToken ct)
    {
        var buffer = new byte[8192];
        int totalRead = 0;
        using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeoutCts.CancelAfter(5000);

        while (totalRead < buffer.Length)
        {
            int n = await stream.ReadAsync(buffer.AsMemory(totalRead, buffer.Length - totalRead), timeoutCts.Token);
            if (n <= 0) return null;
            totalRead += n;

            string text = Encoding.ASCII.GetString(buffer, 0, totalRead);
            int headerEnd = text.IndexOf("\r\n\r\n", StringComparison.Ordinal);
            if (headerEnd >= 0)
            {
                var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                string[] lines = text[..headerEnd].Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
                for (int i = 1; i < lines.Length; i++)
                {
                    int colon = lines[i].IndexOf(':');
                    if (colon > 0)
                    {
                        string k = lines[i][..colon].Trim();
                        string v = lines[i][(colon + 1)..].Trim();
                        result[k] = v;
                    }
                }
                return result;
            }
        }
        return null;
    }

    private async Task ReceiveLoopAsync(ConnectedClient client, Action<string> onClientIdKnown, CancellationToken ct)
    {
        var recvBuf = new byte[64 * 1024];
        using var ms = new MemoryStream();

        while (client.Socket.State == WebSocketState.Open && !ct.IsCancellationRequested)
        {
            ms.SetLength(0);
            WebSocketReceiveResult result;
            do
            {
                result = await client.Socket.ReceiveAsync(recvBuf, ct);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    await client.Socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None);
                    return;
                }
                if (ms.Length + result.Count > MaxMessageBytes) return;
                ms.Write(recvBuf, 0, result.Count);
            } while (!result.EndOfMessage);

            if (result.MessageType != WebSocketMessageType.Text) continue;

            string json = Encoding.UTF8.GetString(ms.GetBuffer(), 0, (int)ms.Length);
            HandleClientJson(client, json, onClientIdKnown);
        }
    }

    private void HandleClientJson(ConnectedClient client, string json, Action<string> onClientIdKnown)
    {
        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (!root.TryGetProperty("type", out var typeProp)) return;
            string type = typeProp.GetString() ?? string.Empty;

            if (root.TryGetProperty("clientId", out var cidProp))
            {
                string? cid = cidProp.GetString();
                if (!string.IsNullOrWhiteSpace(cid)) onClientIdKnown(cid);
            }

            switch (type)
            {
                case "ping":
                    _ = SendJsonAsync(client, new { type = "pong", ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() });
                    break;

                case "focus":
                    if (root.TryGetProperty("browser", out var bProp))
                        client.Browser = bProp.GetString() ?? client.Browser;
                    if (root.TryGetProperty("focusedWindowId", out var fwProp) && fwProp.TryGetInt32(out int fwid))
                        client.FocusedWindowId = fwid;
                    if (root.TryGetProperty("lastFocusTs", out var lftProp) && lftProp.TryGetInt64(out long lft))
                        client.LastFocusTs = lft;
                    break;

                case "state":
                    if (root.TryGetProperty("browser", out var brProp))
                        client.Browser = brProp.GetString() ?? client.Browser;
                    if (root.TryGetProperty("focusedWindowId", out var fProp) && fProp.TryGetInt32(out int fid))
                        client.FocusedWindowId = fid;
                    if (root.TryGetProperty("lastFocusTs", out var tsProp) && tsProp.TryGetInt64(out long lts))
                        client.LastFocusTs = lts;

                    if (root.TryGetProperty("windows", out var winsProp))
                    {
                        var wins = JsonSerializer.Deserialize<List<BrowserWindowDto>>(winsProp.GetRawText(), JsonOpts);
                        if (wins is not null)
                        {
                            client.Windows = wins;

                            // Prune thumbnails of closed tabs
                            var liveTabs = new HashSet<int>();
                            foreach (var w in wins)
                                foreach (var t in w.Tabs)
                                    liveTabs.Add(t.Id);
                            foreach (int tid in client.Thumbnails.Keys)
                            {
                                if (!liveTabs.Contains(tid)) client.Thumbnails.TryRemove(tid, out _);
                            }
                        }
                    }

                    if (root.TryGetProperty("favicons", out var favsProp) && favsProp.ValueKind == JsonValueKind.Object)
                    {
                        foreach (var prop in favsProp.EnumerateObject())
                        {
                            string? b64 = prop.Value.GetString();
                            if (!string.IsNullOrEmpty(b64) && !client.Favicons.ContainsKey(prop.Name))
                            {
                                try { client.Favicons[prop.Name] = Convert.FromBase64String(b64); } catch { }
                            }
                        }
                    }
                    ClientsChanged?.Invoke();
                    break;

                case "thumbnail":
                    if (root.TryGetProperty("tabId", out var tidProp) && tidProp.TryGetInt32(out int tabId) &&
                        root.TryGetProperty("data", out var dataProp))
                    {
                        string? b64 = dataProp.GetString();
                        if (!string.IsNullOrEmpty(b64))
                        {
                            try
                            {
                                byte[] bytes = Convert.FromBase64String(b64);
                                client.Thumbnails[tabId] = bytes;
                                ThumbnailUpdated?.Invoke(client.ClientId, tabId, bytes);
                            }
                            catch { }
                        }
                    }
                    break;

                case "thumbnailBatch":
                    if (root.TryGetProperty("thumbnails", out var batchProp) && batchProp.ValueKind == JsonValueKind.Object)
                    {
                        foreach (var prop in batchProp.EnumerateObject())
                        {
                            if (int.TryParse(prop.Name, out int tid))
                            {
                                string? b64 = prop.Value.GetString();
                                if (!string.IsNullOrEmpty(b64))
                                {
                                    try { client.Thumbnails[tid] = Convert.FromBase64String(b64); } catch { }
                                }
                            }
                        }
                    }
                    break;
            }
        }
        catch { }
    }

    private static async Task SendJsonAsync(ConnectedClient client, object payload)
    {
        if (client.Socket.State != WebSocketState.Open) return;
        byte[] bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload));
        await client.SendLock.WaitAsync().ConfigureAwait(false);
        try
        {
            if (client.Socket.State == WebSocketState.Open)
            {
                await client.Socket.SendAsync(bytes, WebSocketMessageType.Text, true, CancellationToken.None).ConfigureAwait(false);
            }
        }
        catch { }
        finally
        {
            client.SendLock.Release();
        }
    }

    public void Dispose()
    {
        _cts.Cancel();
        try { _listener?.Stop(); } catch { }
        foreach (var c in _clients.Values)
        {
            try { c.Socket.Abort(); c.Socket.Dispose(); } catch { }
        }
        _clients.Clear();
        _cts.Dispose();
    }
}
