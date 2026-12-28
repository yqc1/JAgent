[CmdletBinding()]
param(
    [switch]$SkipBuild,
    [string]$OutputPath = 'dist'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$before = $env:JAVA_HOME
Push-Location -LiteralPath $root
try {
    if ($env:JAGENT_JAVA_HOME) { $env:JAVA_HOME = $env:JAGENT_JAVA_HOME }
    elseif (Test-Path -LiteralPath "$env:USERPROFILE\.jdks\21\bin\jpackage.exe") {
        $env:JAVA_HOME = "$env:USERPROFILE\.jdks\21"
    }
    if (!$env:JAVA_HOME -or !(Test-Path -LiteralPath "$env:JAVA_HOME\bin\jpackage.exe")) {
        throw 'Select a full JDK 21 with JAVA_HOME or JAGENT_JAVA_HOME.'
    }
    $java = Join-Path $env:JAVA_HOME 'bin\java.exe'
    $packager = Join-Path $env:JAVA_HOME 'bin\jpackage.exe'
    if (!$SkipBuild) {
        & .\mvnw.cmd -B -ntp clean verify
        if ($LASTEXITCODE -ne 0) { throw 'Maven verification failed' }
    }
    $output = [IO.Path]::GetFullPath((Join-Path $root $OutputPath))
    if ([IO.Path]::IsPathRooted($OutputPath)) { $output = [IO.Path]::GetFullPath($OutputPath) }
    if (Test-Path -LiteralPath $output) {
        $output = Join-Path $output ("release-" + (Get-Date -Format yyyyMMdd-HHmmss))
    }
    $work = Join-Path $root ('target\package-' + [Guid]::NewGuid().ToString('N'))
    $inputDir = Join-Path $work 'input'
    $preview = Join-Path $work 'preview'
    $cli = Join-Path $output 'JAgent-backend'
    foreach ($dir in @($inputDir, $preview, $cli)) { [IO.Directory]::CreateDirectory($dir) | Out-Null }
    $desktopJar = Join-Path $inputDir 'jagent-desktop.jar'
    Copy-Item -LiteralPath 'jagent-desktop\target\jagent-desktop-0.11.0-all.jar' -Destination $desktopJar
    Copy-Item -LiteralPath 'jagent-server\target\jagent-server-0.11.0-all.jar' -Destination (Join-Path $cli 'jagent.jar')
    Copy-Item -LiteralPath 'jagent.cmd','jagent' -Destination $cli
    & $java '-Djava.awt.headless=true' '-Dawt.useSystemAAFontSettings=on' -jar $desktopJar --snapshot $preview
    if ($LASTEXITCODE -ne 0) { throw 'Desktop verification failed' }

    # A Windows ICO directory can store a 256x256 PNG frame directly.
    $icon = Join-Path $work 'jagent.ico'
    $png = [IO.File]::ReadAllBytes((Join-Path $preview 'icon.png'))
    $writer = [IO.BinaryWriter]::new([IO.File]::Create($icon))
    try {
        $writer.Write([byte[]](0,0,1,0,1,0,0,0,0,0,1,0,32,0))
        $writer.Write([Int32]$png.Length)
        $writer.Write([Int32]22)
        $writer.Write($png)
    } finally { $writer.Dispose() }
    $props = Join-Path $work 'cli.properties'
    [IO.File]::WriteAllText($props, "main-class=dev.jagent.server.Main" + [Environment]::NewLine + "win-console=true")
    $modules = 'java.desktop,java.net.http,jdk.httpserver,jdk.crypto.ec,jdk.charsets,jdk.localedata,java.naming,java.logging,java.management,jdk.unsupported'
    $params = @('--type', 'app-image', '--name', 'JAgent', '--dest', $output,
        '--app-version', '0.11.0', '--vendor', 'JAgent contributors',
        '--input', $inputDir, '--main-jar', 'jagent-desktop.jar', '--main-class', 'dev.jagent.desktop.Desktop',
        '--java-options', '-Dfile.encoding=UTF-8', '--add-launcher', "jagent-cli=$props",
        '--icon', $icon, '--add-modules', $modules, '--jlink-options',
        '--strip-debug --no-header-files --no-man-pages --compress=2 --include-locales=en,zh')
    & $packager @params
    if ($LASTEXITCODE -ne 0) { throw 'jpackage failed' }
    $image = Join-Path $output 'JAgent'
    foreach ($dir in @($cli, $image)) {
        Copy-Item -LiteralPath 'LICENSE','SECURITY.md','README.md' -Destination $dir
        Copy-Item -LiteralPath 'examples','docs','third-party' -Destination $dir -Recurse
    }
    $check = & (Join-Path $image 'jagent-cli.exe') demo --worker lead --json
    if ($LASTEXITCODE -ne 0 -or ($check | ConvertFrom-Json).usage.toolCalls -ne 3) {
        throw 'Bundled CLI verification failed'
    }
    $shots = Join-Path $work 'bundled'
    $process = Start-Process -FilePath (Join-Path $image 'JAgent.exe') -ArgumentList @('--snapshot', ('"' + $shots + '"')) -PassThru -WindowStyle Hidden
    if (!$process.WaitForExit(40000)) { Stop-Process -InputObject $process -Force; throw 'Desktop check timed out' }
    if ($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath (Join-Path $shots 'review.png'))) {
        throw 'Bundled desktop verification failed'
    }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    foreach ($item in @(@{name='JAgent-backend';source=$cli}, @{name='JAgent-windows-x64';source=$image})) {
        $file = Join-Path $output ($item.name + '.zip')
        [IO.Compression.ZipFile]::CreateFromDirectory($item.source,$file,[IO.Compression.CompressionLevel]::Optimal,$true)
        Get-FileHash -LiteralPath $file -Algorithm SHA256
    }
    Write-Output "Verified release: $output"
} finally {
    Pop-Location
    $env:JAVA_HOME = $before
}
