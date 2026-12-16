# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Ernst Schollenberger
# This file is part of TraceLine by Scholle.
$ErrorActionPreference = 'Stop'
if ($env:CI -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or !$env:RUNNER_TEMP) { throw 'Nur auf einem wegwerfbaren Windows-CI-Runner ausführen.' }
$repo = Split-Path $PSScriptRoot -Parent
$version = (Get-Content (Join-Path $repo 'package.json') -Raw | ConvertFrom-Json).version
$installers = @(Get-ChildItem (Join-Path $repo 'src-tauri/target/release/bundle/nsis') -File | Where-Object { $_.Name -match ('_' + [regex]::Escape($version) + '_x64-setup\.exe$') })
if ($installers.Count -ne 1) { throw 'Genau ein NSIS-x64-Installer der aktuellen Paketversion erforderlich.' }
$installer = $installers[0]
Write-Output "Installer: $($installer.Name); SHA-256: $((Get-FileHash $installer.FullName -Algorithm SHA256).Hash)"
$temporary = Join-Path $env:RUNNER_TEMP ('osint smoke ü ' + [guid]::NewGuid().ToString('N'))
$destination = Join-Path $temporary 'Installierte Anwendung'
New-Item -ItemType Directory -Path $temporary | Out-Null
$logIndex = 0

function Stop-OwnedProcessTree($Process) {
    $Process.Refresh()
    if (!$Process.HasExited) {
        # Only the tree rooted at this test's own Start-Process PID is targeted.
        & taskkill.exe /PID $Process.Id /T /F | Out-Null
        if (!$Process.WaitForExit(10000)) { throw 'Eigener Testprozess konnte nicht beendet werden.' }
    }
}
function Invoke-BoundedProcess([string]$File, [string[]]$Arguments, [int]$TimeoutSeconds = 120) {
    $script:logIndex++
    $stdout = Join-Path $temporary ("process-$script:logIndex.stdout")
    $stderr = Join-Path $temporary ("process-$script:logIndex.stderr")
    $process = Start-Process -FilePath $File -ArgumentList $Arguments -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    try {
        while (!$process.WaitForExit(200)) {
            if ([DateTime]::UtcNow -ge $deadline) { throw "Zeitlimit für $File überschritten." }
            foreach ($log in @($stdout, $stderr)) {
                if ((Test-Path $log) -and (Get-Item $log).Length -gt 2097152) { throw 'Testprozess überschreitet die Diagnosegrenze.' }
            }
        }
        $process.WaitForExit()
        if ($process.ExitCode -ne 0) { throw "Prozess fehlgeschlagen ($($process.ExitCode)): $File; Diagnose: $stderr" }
        if ((Get-Item $stdout).Length -gt 2097152 -or (Get-Item $stderr).Length -gt 2097152) { throw 'Testprozess überschreitet die Diagnosegrenze.' }
        return (Get-Content $stdout -Raw)
    } finally { Stop-OwnedProcessTree $process }
}

$previousLocal = $env:LOCALAPPDATA
$previousRoaming = $env:APPDATA
$env:LOCALAPPDATA = Join-Path $temporary 'Local'
$env:APPDATA = Join-Path $temporary 'Roaming'
New-Item -ItemType Directory -Path $env:LOCALAPPDATA, $env:APPDATA | Out-Null
try {
    foreach ($phase in @('Installation', 'Erneute Installation derselben Version')) {
        # NSIS requires /D last and unquoted; its value includes the remaining spaces.
        Invoke-BoundedProcess $installer.FullName @('/S', "/D=$destination") | Out-Null
        $binary = Join-Path $destination 'osint-berichtsbaukasten.exe'
        if (!(Test-Path $binary -PathType Leaf)) { throw 'Installierte Anwendung fehlt.' }
        $runtimes = @(Get-ChildItem $destination -Recurse -File -Filter 'osint-llm-worker.exe')
        if ($runtimes.Count -ne 1) { throw 'Genau ein installierter stdio-Worker erforderlich.' }
        $runtime = $runtimes[0]
        $runtimeVersion = Invoke-BoundedProcess $runtime.FullName @('--version') 15
        if ($runtimeVersion.Trim() -ne 'osint-llm-worker protocol=1 llama=b10516') { throw 'Lokaler stdio-Worker startet nicht mit dem erwarteten Protokoll.' }
        $runtimeFiles = @(Get-ChildItem $runtime.DirectoryName | ForEach-Object { $_.Name } | Sort-Object)
        $expectedFiles = @('LICENSE', 'RUNTIME_BUILD.json', 'RUNTIME_VERSION.txt', 'osint-llm-worker.exe') | Sort-Object
        if (Compare-Object $expectedFiles $runtimeFiles) { throw 'Worker-Paket enthält unerwartete Dateien (CLI/Server/RPC/DLL/Modell).' }
        if (Get-ChildItem $destination -Recurse -File | Where-Object { $_.Name -match '^(llama-cli|llama-server)\.exe$|ggml-rpc|\.gguf$' }) { throw 'Veraltete CLI-/Server-/RPC-Komponente oder Modell im Installer.' }
        Write-Output "Installierter Worker SHA-256: $((Get-FileHash $runtime.FullName -Algorithm SHA256).Hash)"
        $contract = Join-Path $PSScriptRoot 'test-llm-security.mjs'
        $contractArgs = @(('"' + $contract + '"'), '--native-contract', '--runtime', ('"' + $runtime.FullName + '"'))
        Write-Output (Invoke-BoundedProcess (Get-Command node).Source $contractArgs 180)
        $application = Start-Process -FilePath $binary -PassThru
        try {
            if ($application.WaitForExit(8000)) { throw 'Installierte Anwendung wurde vorzeitig beendet.' }
            Write-Output 'Nativer Start: Prozess acht Sekunden aktiv; noch kein interaktiver UI-Nachweis.'
        } finally { Stop-OwnedProcessTree $application }
        Write-Output "$phase erfolgreich; EXE und installierter Worker geprüft."
    }
} finally {
    try {
        if (Test-Path $destination) {
            $uninstallers = @(Get-ChildItem $destination -File -Filter '*uninstall*.exe')
            if ($uninstallers.Count -ne 1) { throw 'Genau ein Uninstaller für die eigene Testinstallation erforderlich.' }
            Invoke-BoundedProcess $uninstallers[0].FullName @('/S') 120 | Out-Null
            if (Test-Path (Join-Path $destination 'osint-berichtsbaukasten.exe')) { throw 'Anwendungsdatei ist nach der Deinstallation noch vorhanden.' }
        }
    } finally {
        $env:LOCALAPPDATA = $previousLocal
        $env:APPDATA = $previousRoaming
    }
}
Write-Output 'NSIS-/Prozess-/Runtime-Smoke bestanden, einschließlich nativer kontrollierter Fehlerframes. Kein versionsübergreifender Upgrade-, Dialog-, Restore-, echter Modell- oder GUI-Nachweis. Testdiagnosen bleiben im eigenen temporären Verzeichnis.'
