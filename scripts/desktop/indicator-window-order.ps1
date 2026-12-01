param(
  [Parameter(Mandatory)][long]$Bar,
  [Parameter(Mandatory)][long]$Badge,
  [Parameter(Mandatory)][long]$Other,
  [switch]$ProbeInput
)

$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class IndicatorWindowOrder
{
    [DllImport("user32.dll")]
    private static extern IntPtr GetWindow(IntPtr window, uint command);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
    private static extern IntPtr GetWindowLongPtr(IntPtr window, int index);
    [DllImport("user32.dll")]
    private static extern bool GetWindowDisplayAffinity(IntPtr window, out uint affinity);
    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out Rect bounds, int size);

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect
    {
        public int Left, Top, Right, Bottom;
    }

    public static object VisibleBounds(long window)
    {
        Rect bounds;
        const int extendedFrameBounds = 9;
        int result = DwmGetWindowAttribute(new IntPtr(window), extendedFrameBounds, out bounds, Marshal.SizeOf(typeof(Rect)));
        if (result != 0) Marshal.ThrowExceptionForHR(result);
        return new { x = bounds.Left, y = bounds.Top, width = bounds.Right - bounds.Left, height = bounds.Bottom - bounds.Top };
    }

    public static bool PassesInput(long window)
    {
        return (GetWindowLongPtr(new IntPtr(window), -20).ToInt64() & 0x20) != 0;
    }

    public static uint CaptureAffinity(long window)
    {
        uint affinity;
        return GetWindowDisplayAffinity(new IntPtr(window), out affinity) ? affinity : 0;
    }

    public static bool IsAbove(long upper, long lower)
    {
        IntPtr expected = new IntPtr(upper);
        IntPtr current = new IntPtr(lower);
        const uint previousWindow = 3;
        for (int count = 0; count < 4096; count++)
        {
            current = GetWindow(current, previousWindow);
            if (current == IntPtr.Zero) return false;
            if (current == expected) return true;
        }
        throw new InvalidOperationException("INDICATOR_WINDOW_ORDER_INCOMPLETE");
    }

    public static string Foreground()
    {
        return GetForegroundWindow().ToInt64().ToString();
    }
}
'@

$result = @{
  barAbove = [IndicatorWindowOrder]::IsAbove($Bar, $Other)
  badgeAbove = [IndicatorWindowOrder]::IsAbove($Badge, $Other)
  barAboveBadge = [IndicatorWindowOrder]::IsAbove($Bar, $Badge)
  foreground = [IndicatorWindowOrder]::Foreground()
}
if ($ProbeInput) {
  $result.passesInput = [IndicatorWindowOrder]::PassesInput($Bar)
  $result.captureAffinity = [IndicatorWindowOrder]::CaptureAffinity($Bar)
  $result.probeBounds = [IndicatorWindowOrder]::VisibleBounds($Bar)
  $result.targetBounds = [IndicatorWindowOrder]::VisibleBounds($Badge)
}
$result | ConvertTo-Json -Compress -Depth 3
