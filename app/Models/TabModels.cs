using System.ComponentModel;
using System.Runtime.CompilerServices;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace TabThumbSwitcher.Models;

public sealed class TabItemDto
{
    public int Id { get; set; }
    public string Title { get; set; } = string.Empty;
    public string Url { get; set; } = string.Empty;
    public string Domain { get; set; } = string.Empty;
    public string FaviconKey { get; set; } = string.Empty;
    public bool Active { get; set; }
    public bool Pinned { get; set; }
    public bool Audible { get; set; }
    public bool Discarded { get; set; }
    public bool HasThumbnail { get; set; }
}

public sealed class BrowserWindowDto
{
    public int Id { get; set; }
    public bool Focused { get; set; }
    public int Left { get; set; }
    public int Top { get; set; }
    public int Width { get; set; }
    public int Height { get; set; }
    public string State { get; set; } = "normal";
    public string ActiveTitle { get; set; } = string.Empty;
    public List<TabItemDto> Tabs { get; set; } = [];
}

public sealed class ResolvedBrowserWindow
{
    public required string ClientId { get; init; }
    public required string Browser { get; init; }
    public required BrowserWindowDto Window { get; init; }
    public required IReadOnlyDictionary<int, byte[]> Thumbnails { get; init; }
    public required IReadOnlyDictionary<string, byte[]> Favicons { get; init; }
}

public sealed class SwitcherCardVm : INotifyPropertyChanged
{
    private bool _isSelected;

    public int TabId { get; init; }
    public int WindowId { get; init; }
    public string Title { get; init; } = string.Empty;
    public string Url { get; init; } = string.Empty;
    public string Domain { get; init; } = string.Empty;
    public bool Pinned { get; init; }
    public bool Audible { get; init; }
    public BitmapSource? Thumbnail { get; init; }
    public BitmapSource? Favicon { get; init; }
    public string InitialLetter { get; init; } = "T";

    public bool HasThumbnail => Thumbnail is not null;
    public bool HasFavicon => Favicon is not null;
    public bool ShowInitial => Favicon is null;

    public bool IsSelected
    {
        get => _isSelected;
        set
        {
            if (_isSelected == value) return;
            _isSelected = value;
            OnPropertyChanged();
        }
    }

    public event PropertyChangedEventHandler? PropertyChanged;

    private void OnPropertyChanged([CallerMemberName] string? name = null) =>
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
}
