$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$work = Join-Path $env:TEMP 'mooberry-windows-build'
$package = Join-Path $work 'webview2'
$payload = Join-Path $work 'payload'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$downloads = Join-Path $root 'public/downloads'
$version = '1.0.4022.49'
New-Item -ItemType Directory -Force -Path $work, $payload, $downloads | Out-Null

if (-not (Test-Path (Join-Path $package 'lib/net462/Microsoft.Web.WebView2.WinForms.dll'))) {
    $archive = Join-Path $work 'webview2.zip'
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $archive
    Expand-Archive -LiteralPath $archive -DestinationPath $package -Force
}

$core = Join-Path $package 'lib/net462/Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $package 'lib/net462/Microsoft.Web.WebView2.WinForms.dll'
$loader = Join-Path $package 'runtimes/win-x64/native/WebView2Loader.dll'
Copy-Item -LiteralPath $core, $forms, $loader -Destination $payload -Force

$png = [System.IO.File]::ReadAllBytes((Join-Path $root 'public/mooberry-64.png'))
$icon = Join-Path $work 'mooberry.ico'
$writer = New-Object System.IO.BinaryWriter([System.IO.File]::Create($icon))
try {
    $writer.Write([byte[]](0, 0, 1, 0, 1, 0, 64, 64, 0, 0, 1, 0, 32, 0))
    $writer.Write([int]$png.Length)
    $writer.Write([int]22)
    $writer.Write($png)
} finally { $writer.Dispose() }

$exe = Join-Path $payload 'MooBerry-PDV.exe'
$references = @("/reference:$core", "/reference:$forms", '/reference:System.dll', '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll', '/reference:System.Security.dll', '/reference:System.Web.Extensions.dll')
& $compiler /nologo /codepage:65001 /target:winexe /platform:x64 "/win32icon:$icon" "/out:$exe" @references (Join-Path $PSScriptRoot 'Terminal.cs')
if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar o PDV.' }

$zip = Join-Path $work 'terminal.zip'
$contents = @($exe, (Join-Path $payload 'Microsoft.Web.WebView2.Core.dll'), (Join-Path $payload 'Microsoft.Web.WebView2.WinForms.dll'), (Join-Path $payload 'WebView2Loader.dll'))
Compress-Archive -LiteralPath $contents -DestinationPath $zip -Force
$setup = Join-Path $downloads 'MooBerry-PDV-Setup-x64.exe'
$references = @('/reference:System.dll', '/reference:System.Windows.Forms.dll', '/reference:System.IO.Compression.dll', '/reference:System.IO.Compression.FileSystem.dll')
& $compiler /nologo /codepage:65001 /target:winexe /platform:x64 "/win32icon:$icon" "/out:$setup" "/resource:$zip,terminal.zip" @references (Join-Path $PSScriptRoot 'Setup.cs')
if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar o instalador.' }
Get-Item -LiteralPath $setup | Select-Object FullName, Length
