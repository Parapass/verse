# Installs or updates Verse on Windows, without npm:
#   irm https://raw.githubusercontent.com/Parapass/verse/main/install.ps1 | iex
# Removes it:
#   & ([scriptblock]::Create((irm https://raw.githubusercontent.com/Parapass/verse/main/install.ps1))) uninstall
# Everything it downloads goes into one folder of its own.
& {
  param([string]$Action = 'install', [Parameter(ValueFromRemainingArguments)][string[]]$Rest)
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $Version = '0.8.0'
  $NodeVersion = '24.24.0'
  $Sums = @{
    x64   = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
    arm64 = 'e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f'
  }
  if ($Action -notin 'install', 'uninstall', 'status') { throw 'Verse: use install, uninstall or status.' }

  $Dir = Join-Path $env:LOCALAPPDATA 'verse-installer'
  $Temp = Join-Path $Dir ('temp-' + [guid]::NewGuid().ToString('N'))
  $Package = Join-Path $Dir 'package'
  $Tar = Join-Path $env:SystemRoot 'System32\tar.exe'
  New-Item -ItemType Directory -Force $Temp | Out-Null

  try {
    # Your Node.js if it is new enough, otherwise a copy just for Verse.
    $Node = $null
    $Found = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($Found -and -not $env:VERSE_OWN_NODE) {
      $Text = & $Found.Source --version
      if ($Text -match '^v(\d+)\.' -and [int]$Matches[1] -ge 22) { $Node = $Found.Source }
    }
    if (-not $Node) {
      $Node = Join-Path $Dir "node-$NodeVersion.exe"
      if (-not (Test-Path $Node)) {
        $Arch = if ('ARM64' -in $env:PROCESSOR_ARCHITECTURE, $env:PROCESSOR_ARCHITEW6432) { 'arm64' } else { 'x64' }
        $Name = "node-v$NodeVersion-win-$Arch"
        $Zip = Join-Path $Temp 'node.zip'
        Write-Host 'Downloading Node.js for Verse...'
        Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/v$NodeVersion/$Name.zip" -OutFile $Zip
        $Hash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($Zip))) -replace '-'
        if ($Hash -ne $Sums[$Arch]) { throw 'Verse: the Node.js download is damaged. Try again.' }
        & $Tar -xf $Zip -C $Temp "$Name/node.exe"
        if ($LASTEXITCODE) { throw 'Verse: could not unpack Node.js.' }
        Remove-Item (Join-Path $Dir 'node-*.exe')
        Move-Item (Join-Path $Temp "$Name\node.exe") $Node
      }
    }

    if ($Action -eq 'install' -or -not (Test-Path (Join-Path $Package 'cli.cjs'))) {
      $File = Join-Path $Temp 'verse.tgz'
      Write-Host "Downloading Verse $Version..."
      if ($env:VERSE_PACKAGE) { Copy-Item $env:VERSE_PACKAGE $File }
      else { Invoke-WebRequest -UseBasicParsing "https://github.com/Parapass/verse/releases/download/v$Version/verse-deezer-cli-$Version.tgz" -OutFile $File }
      & $Tar -xzf $File -C $Temp
      if ($LASTEXITCODE) { throw 'Verse: could not unpack the download.' }
      if (Test-Path $Package) { Remove-Item -Recurse -Force $Package }
      Move-Item (Join-Path $Temp 'package') $Package
    }

    & $Node (Join-Path $Package 'cli.cjs') $Action @Rest
    $Failed = $LASTEXITCODE
  } finally {
    Remove-Item -Recurse -Force $Temp -ErrorAction SilentlyContinue
  }
  if ($Failed) { throw "Verse: $Action did not finish. The reason is above." }
  if ($Action -eq 'uninstall') { Remove-Item -Recurse -Force $Dir }
} @args
