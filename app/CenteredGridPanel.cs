using System.Windows;
using System.Windows.Controls;

namespace TabThumbSwitcher;

/// <summary>
/// Uniform grid panel that horizontally centers any partial row (e.g. the last row when
/// tab count is not a multiple of Columns), matching Windows 11 Alt+Tab layout.
/// </summary>
public sealed class CenteredGridPanel : Panel
{
    public static readonly DependencyProperty ColumnsProperty =
        DependencyProperty.Register(
            nameof(Columns),
            typeof(int),
            typeof(CenteredGridPanel),
            new FrameworkPropertyMetadata(5, FrameworkPropertyMetadataOptions.AffectsMeasure | FrameworkPropertyMetadataOptions.AffectsArrange));

    public int Columns
    {
        get => (int)GetValue(ColumnsProperty);
        set => SetValue(ColumnsProperty, value);
    }

    private double _cellWidth;
    private double _cellHeight;

    protected override Size MeasureOverride(Size availableSize)
    {
        int count = InternalChildren.Count;
        if (count == 0) return new Size(0, 0);

        int cols = Math.Max(1, Math.Min(Columns, count));
        int rows = (int)Math.Ceiling(count / (double)cols);

        double maxW = 0;
        double maxH = 0;
        var infinite = new Size(double.PositiveInfinity, double.PositiveInfinity);

        foreach (UIElement child in InternalChildren)
        {
            child.Measure(infinite);
            if (child.DesiredSize.Width > maxW) maxW = child.DesiredSize.Width;
            if (child.DesiredSize.Height > maxH) maxH = child.DesiredSize.Height;
        }

        _cellWidth = maxW;
        _cellHeight = maxH;

        return new Size(cols * _cellWidth, rows * _cellHeight);
    }

    protected override Size ArrangeOverride(Size finalSize)
    {
        int count = InternalChildren.Count;
        if (count == 0) return finalSize;

        int cols = Math.Max(1, Math.Min(Columns, count));
        int rows = (int)Math.Ceiling(count / (double)cols);

        for (int r = 0; r < rows; r++)
        {
            int startIndex = r * cols;
            int itemsInRow = Math.Min(cols, count - startIndex);
            double rowWidth = itemsInRow * _cellWidth;
            double startX = Math.Round((finalSize.Width - rowWidth) / 2.0);
            double y = r * _cellHeight;

            for (int c = 0; c < itemsInRow; c++)
            {
                UIElement child = InternalChildren[startIndex + c];
                child.Arrange(new Rect(startX + c * _cellWidth, y, _cellWidth, _cellHeight));
            }
        }

        return finalSize;
    }
}
