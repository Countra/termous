# Windows PowerShell 5.1 需要 UTF-8 BOM，确保中文注释在系统代码页下仍能正确解析。
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('find', 'close', 'kill')]
    [string] $Action
)

$ErrorActionPreference = 'Stop'

try {
    # 路径经环境传递，不插入 PowerShell 源码；中文、单引号及 $ 等字符均按原值处理。
    $directory = $env:TERMOUS_INSTALLER_APPLICATION_DIRECTORY
    if ([string]::IsNullOrWhiteSpace($directory) -or -not [IO.Path]::IsPathRooted($directory)) {
        throw 'Invalid application directory'
    }
    $fullPath = [IO.Path]::GetFullPath($directory)
    $root = [IO.Path]::GetPathRoot($fullPath)
    $prefix = $fullPath.TrimEnd([char]92) + [char]92
    # 不接受 C:foo、\foo 或盘符／共享根目录，避免异常参数扩大进程关闭范围。
    if (-not [IO.Path]::GetPathRoot($directory).Equals($root, [StringComparison]::OrdinalIgnoreCase) -or
        $prefix.TrimEnd([char]92).Equals($root.TrimEnd([char]92), [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Invalid application directory'
    }
    $processes = @(Get-CimInstance -ClassName Win32_Process -ErrorAction Stop | Where-Object {
        $_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)
    })
    if ($Action -eq 'find') {
        if ($processes.Count -gt 0) { exit 0 }
        # 与 PowerShell 自身的解析／策略失败退出码 1 区分。
        exit 3
    }

    foreach ($candidate in $processes) {
        $process = $null
        try {
            try {
                $process = [Diagnostics.Process]::GetProcessById($candidate.ProcessId)
            } catch [ArgumentException] {
                # 枚举之后自然退出属于成功，不再凭旧 PID 寻找其他进程。
                continue
            }
            # 固定进程句柄并重新检查路径，避免枚举与终止之间的 PID 复用误伤其他目录。
            $null = $process.Handle
            if ($process.HasExited) { continue }
            if (-not $process.Path.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { continue }
            if ($Action -eq 'kill') {
                $process.Kill()
            } else {
                # 第一轮只请求窗口正常关闭；是否真正退出仍由安装器后续查询确认。
                $null = $process.CloseMainWindow()
            }
        } catch {
            if ($null -eq $process -or -not $process.HasExited) { throw }
        } finally {
            if ($null -ne $process) { $process.Dispose() }
        }
    }
    exit 0
} catch {
    # 控制台只输出稳定英文摘要；检查失败绝不能冒充“没有运行中的进程”。
    [Console]::Error.WriteLine('Application process operation failed: action=' + $Action +
        ' type=' + $_.Exception.GetType().FullName + ' hresult=' + $_.Exception.HResult)
    exit 2
}
