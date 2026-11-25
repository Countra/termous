param(
  [Parameter(Mandatory)][long]$Bar,
  [Parameter(Mandatory)][long]$Badge,
  [Parameter(Mandatory)][long]$Other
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

@{
  barAbove = [IndicatorWindowOrder]::IsAbove($Bar, $Other)
  badgeAbove = [IndicatorWindowOrder]::IsAbove($Badge, $Other)
  barAboveBadge = [IndicatorWindowOrder]::IsAbove($Bar, $Badge)
  foreground = [IndicatorWindowOrder]::Foreground()
} | ConvertTo-Json -Compress
