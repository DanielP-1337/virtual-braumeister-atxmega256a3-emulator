#requires -Version 5.1
<#
.SYNOPSIS
    Startet KNX Virtual Lab auf der WLAN-IPv4 des Notebooks.
.DESCRIPTION
    Nur im vertrauten Heimnetz verwenden. HTTP und WebSocket sind unverschlüsselt.
    Der QR-Code enthält den Sitzungscode. QR-Code und Screenshots privat halten.
    Am Notebook verbindet "Labor im Browser öffnen" den Schaltaktor 1.1.2.
    Am Handy den QR-Code scannen und den Link öffnen. Der Taster 1.1.1
    verbindet sich automatisch. Beide Geräte verwenden die Gruppe 1/0/1.
    Für andere Einstellungen "Trennen" wählen oder die Basisadresse öffnen.
    Bei belegter Adresse oder falschem Code bleibt das Formular zur Korrektur offen.
    Der Browser entfernt den Code nach der Übernahme aus der Adresszeile.
    Nach einem Neustart des Servers den neuen QR-Code scannen.
    Das Schließen des Fensters beendet den hier gestarteten Server.
    Benötigt Windows, Node.js 24 und Python ab 3.11. Keine zusätzlichen PowerShell-Module.
    Im Klon direkt aus scripts\knx starten. Alternativ nur diese Datei in
    einen leeren Ordner virtual-braumeister-atxmega256a3-emulator legen.
    Beim ersten Start klont das Skript main in denselben Ordner.
    Aktualisiert den Git-Klon vor dem Serverstart nur auf main per Fast-Forward.
    Git für Windows ist für die Updateprüfung erforderlich. Keine Pushes.
    Prüft die KNX-Regel für den ausgewählten TCP-Port. Nur nach Zustimmung
    wird eine fehlende Regel dauerhaft angelegt (Privat, WLAN, lokales Subnetz).
    Standardname KNX-Virtual-Lab, bei anderen Ports z. B. KNX-Virtual-Lab-4175.
    Ablehnen lässt die Firewall unverändert. Der Server startet trotzdem.
    Zum Kopieren des vollständigen Sitzungscodes die Schaltfläche verwenden.
.PARAMETER ShowVersion
    Zeigt die lokale KNX-Version ohne Git-Zugriff, Firewallprüfung oder Serverstart.
.PARAMETER SkipFirewallCheck
    Unterdrückt die Firewall-Prüfung und die Rückfrage zur Regelerstellung.
.PARAMETER SkipUpdate
    Startet ohne Git-Zugriff mit den vorhandenen Projektdateien.
.PARAMETER Setup
    Installiert die Python-Abhängigkeiten auch bei vorhandener Umgebung erneut.
.EXAMPLE
    .\scripts\knx\Start-KNX-Lab.ps1 -SkipUpdate
.EXAMPLE
    .\scripts\knx\Start-KNX-Lab.ps1
.EXAMPLE
    .\scripts\knx\Start-KNX-Lab.ps1 -RepoPath 'C:\Git\virtual-braumeister-atxmega256a3-emulator' -Port 4175
.EXAMPLE
    .\scripts\knx\Start-KNX-Lab.ps1 -WlanIP 192.168.178.42
#>
[CmdletBinding()]
param(
    [string]$RepoPath,
    [ValidateRange(1024,65535)][int]$Port = 4174,
    [string]$WlanIP,
    [switch]$Setup,
    [switch]$SkipUpdate,
    [switch]$SkipFirewallCheck,
    [switch]$ShowVersion
)

$ErrorActionPreference = 'Stop'
if (-not $ShowVersion -and $env:OS -ne 'Windows_NT') { throw 'Dieses Skript benötigt Windows mit Desktop.' }

function Get-KnxLabTitle {
    param([string]$Root)

    $title = 'KNX Virtual Lab'
    $page = Get-Content -LiteralPath (Join-Path $Root 'knx-network.html') -Raw -Encoding UTF8
    # Ältere Klone haben noch die einfache Kopfzeile ohne Versionsmarkierung.
    $pattern = '(?:<span\s+id="knx-version">|<span>\s*LAN\s*·)\s*(v[0-9]+\.[0-9]+(?:\.[0-9]+)?(?:-[0-9A-Za-z.-]+)?)\s*</span>'
    $versions = [regex]::Matches([string]$page, $pattern)
    if ($versions.Count -eq 1) {
        return $title + ' ' + $versions[0].Groups[1].Value
    }
    Write-Warning 'Keine eindeutige KNX-Version in knx-network.html gefunden. Die Versionsanzeige entfällt.'
    return $title
}

function Confirm-KnxFirewall {
    param([ValidateRange(1024,65535)][int]$TcpPort, [int]$NicIndex)

    # Nur dieser feste Block darf bei Bedarf erhöht laufen. Keine Projektdateien,
    # Benutzereingaben, Git-, Python- oder Serverbefehle in diesem Block.
    $probe = {
        param([int]$TcpPort, [int]$NicIndex, [switch]$Create)
        $ErrorActionPreference = 'Stop'
        $name = 'KNX-Virtual-Lab'
        if ($TcpPort -ne 4174) { $name += '-' + $TcpPort }
        $profiles = @(Get-NetConnectionProfile -InterfaceIndex $NicIndex)
        if ($profiles.Count -ne 1 -or $profiles[0].NetworkCategory -ne 'Private') { return 2 }
        $policy = Get-NetFirewallProfile -PolicyStore ActiveStore -Name Private
        if ([string]$policy.Enabled -eq 'False') { return 3 }
        if ([string]$policy.AllowInboundRules -eq 'False') { return 4 }

        function Get-KnxRuleState {
            # Auch eine gleichnamige, deaktivierte oder anders konfigurierte
            # Regel bleibt unangetastet. 0 = passend, 1 = fehlt, 5 = Konflikt.
            $found = @(Get-NetFirewallRule -PolicyStore ActiveStore | Where-Object { $_.Name -eq $name })
            if ($found.Count -eq 0) { return 1 }
            if ($found.Count -ne 1) { return 5 }
            $rule = $found[0]
            if ([string]$rule.Enabled -ne 'True' -or $rule.Action -ne 'Allow' -or
                $rule.Direction -ne 'Inbound' -or [string]$rule.Profile -ne 'Private') { return 5 }
            $ports = $rule | Get-NetFirewallPortFilter
            $address = $rule | Get-NetFirewallAddressFilter
            $medium = $rule | Get-NetFirewallInterfaceTypeFilter
            $app = $rule | Get-NetFirewallApplicationFilter
            if ([string]$ports.Protocol -notin @('TCP','6') -or
                ($ports.LocalPort -join ',') -ne [string]$TcpPort -or
                ($ports.RemotePort -join ',') -ne 'Any' -or
                ($address.RemoteAddress -join ',') -notin @('LocalSubnet','LocalSubnet4') -or
                ($address.LocalAddress -join ',') -ne 'Any' -or
                ($medium.InterfaceType -join ',') -ne 'Wireless' -or
                $app.Program -ne 'Any') { return 5 }
            return 0
        }

        $state = Get-KnxRuleState
        if ($state -ne 1) { return $state }
        if ([string]$policy.AllowLocalFirewallRules -eq 'False') { return 4 }
        if (-not $Create) { return 1 }
        $settings = @{
            Name = $name
            DisplayName = ('KNX Virtual Lab - TCP ' + $TcpPort)
            Direction = 'Inbound'
            Protocol = 'TCP'
            LocalPort = $TcpPort
            RemoteAddress = 'LocalSubnet'
            InterfaceType = 'Wireless'
            Profile = 'Private'
            Action = 'Allow'
            Enabled = 'True'
            PolicyStore = 'PersistentStore'
        }
        New-NetFirewallRule @settings | Out-Null
        if ((Get-KnxRuleState) -eq 0) { return 0 }
        return 6
    }

    try {
        $state = & $probe -TcpPort $TcpPort -NicIndex $NicIndex
    } catch {
        # Fehlende Leserechte sind kein Nachweis für eine fehlende Regel.
        Write-Warning ('Firewall-Prüfung nicht möglich. ' + $_.Exception.Message)
        $state = 7
    }
    if ($state -in @(1,7)) {
        $question = if ($state -eq 1) {
            'Die KNX-Firewallregel fehlt. Jetzt dauerhaft anlegen?'
        } else {
            'Mit Administratorrechten prüfen und nur bei fehlender KNX-Regel dauerhaft anlegen?'
        }
        $question += [Environment]::NewLine + [Environment]::NewLine +
            "Eingehend TCP $TcpPort, nur WLAN im Profil Privat." + [Environment]::NewLine +
            'Zugriff aus dem lokalen Subnetz. Die Regel bleibt nach dem Beenden bestehen.' +
            [Environment]::NewLine + [Environment]::NewLine +
            'Bei Nein startet das Labor ohne Änderung der Firewall.'
        $decision = [System.Windows.Forms.MessageBox]::Show(
            $question, 'KNX Virtual Lab – Windows-Firewall',
            [System.Windows.Forms.MessageBoxButtons]::YesNo,
            [System.Windows.Forms.MessageBoxIcon]::Question,
            [System.Windows.Forms.MessageBoxDefaultButton]::Button2)
        if ($decision -ne [System.Windows.Forms.DialogResult]::Yes) {
            return 'Keine Freigabe erteilt'
        }
        try {
            # Die erhöhte Instanz prüft Profil und Regel erneut. Nur Ganzzahlen
            # und der oben definierte Code werden in die Befehlszeile übernommen.
            $system = [Environment]::GetFolderPath([System.Environment+SpecialFolder]::System)
            $shell = Join-Path $system 'WindowsPowerShell\v1.0\powershell.exe'
            $command = '$env:PSModulePath = $PSHOME + ''\Modules''; try { $rc = & {' +
                $probe.ToString() + '} -TcpPort ' + $TcpPort + ' -NicIndex ' + $NicIndex +
                ' -Create; exit ([int]$rc) } catch { exit 8 }'
            $arguments = '-NoLogo -NoProfile -NonInteractive -Command "' + $command + '"'
            $process = Start-Process -FilePath $shell -ArgumentList $arguments -WorkingDirectory $system -Verb RunAs -Wait -PassThru
            $state = $process.ExitCode
            $process.Dispose()
        } catch {
            Write-Warning $_.Exception.Message
            return 'Administratorfreigabe abgebrochen oder fehlgeschlagen'
        }
    }
    switch ($state) {
        0 { return 'Regel aktiv' }
        2 { return 'WLAN-Profil ist nicht privat' }
        3 { return 'Private Firewall ist deaktiviert' }
        4 { return 'Windows-Richtlinie verhindert lokale Freigabe' }
        5 { return 'Vorhandene Regel deaktiviert oder abweichend' }
        6 { return 'Regel angelegt, aber nicht als aktiv bestätigt' }
        default { return 'Regel konnte nicht bestätigt werden' }
    }
}

function Get-KnxWlanAddress {
    foreach ($nic in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
        if ($nic.NetworkInterfaceType -ne 'Wireless80211' -or $nic.OperationalStatus -ne 'Up') { continue }
        foreach ($entry in $nic.GetIPProperties().UnicastAddresses) {
            if ($entry.Address.AddressFamily -ne 'InterNetwork') { continue }
            if ($entry.DuplicateAddressDetectionState -ne 'Preferred') { continue }
            $ipText = $entry.Address.ToString()
            if ($ipText -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)') {
                [pscustomobject]@{ Adapter = $nic.Name; IPv4 = $ipText; IfIndex = $nic.GetIPProperties().GetIPv4Properties().Index }
            }
        }
    }
}

function Initialize-KnxPython {
    param([string]$Root)
    $venv = Join-Path $Root '.venv-knx'
    $exe = Join-Path $venv 'Scripts\python.exe'
    $requirements = Join-Path $Root 'scripts\knx\requirements.txt'
    $exists = Test-Path -LiteralPath $exe -PathType Leaf
    if ($exists) {
        & $exe -c 'import sys; sys.exit(0 if sys.version_info >= (3,11) else 1)'
        if ($LASTEXITCODE -ne 0) { throw 'Die vorhandene .venv-knx benötigt Python ab 3.11.' }
        & $exe -c 'import importlib.util,sys; sys.exit(importlib.util.find_spec(sys.argv[1]) is None)' aiohttp
        if ($LASTEXITCODE -eq 0 -and -not $Setup) { return $exe }
    }
    if (-not $Setup) {
        Write-Host 'Die lokale Python-Umgebung ist noch nicht eingerichtet.'
        $answer = Read-Host 'Jetzt .venv-knx einrichten und Pakete per pip laden? [j/N]'
        if ($answer -notin @('j','ja','y','yes')) { throw 'Einrichtung abgebrochen.' }
    }
    if (-not $exists) {
        if (Get-Command py.exe -CommandType Application -ErrorAction SilentlyContinue) {
            $interpreter = 'py.exe'
            $pyArgs = @('-3')
        } elseif (Get-Command python.exe -CommandType Application -ErrorAction SilentlyContinue) {
            $interpreter = 'python.exe'
            $pyArgs = @()
        } else { throw 'Bitte Python ab 3.11 installieren und PowerShell neu öffnen.' }
        & $interpreter @pyArgs -c 'import sys; sys.exit(0 if sys.version_info >= (3,11) else 1)'
        if ($LASTEXITCODE -ne 0) { throw 'Bitte Python ab 3.11 installieren.' }
        & $interpreter @pyArgs -m venv $venv | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'Das Erstellen von .venv-knx ist fehlgeschlagen.' }
    }
    & $exe -m pip install --disable-pip-version-check -r $requirements | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Installation fehlgeschlagen. Paketquelle prüfen und mit -Setup neu starten.' }
    return $exe
}

function Update-KnxRepository {
    param([string]$Root)
    $existingServer = Test-Path -LiteralPath (Join-Path $Root 'scripts\knx\server.py') -PathType Leaf
    if ($existingServer -and -not (Test-Path -LiteralPath (Join-Path $Root '.git'))) {
        Write-Warning 'Kein Git-Klon. Automatische Updates sind bei ZIP-Kopien nicht möglich.'
        return
    }
    $gitExe = Get-Command git.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $gitExe) {
        if (-not $existingServer) { throw 'Für den Erststart bitte Git für Windows installieren und PowerShell neu öffnen.' }
        Write-Warning 'Git für Windows fehlt. Verwende den lokalen Stand.'
        return
    }

    # Bereits vor dem ersten Setup nutzbar, auch wenn scripts\knx noch fehlt.
    $runtime = Join-Path $Root '.venv-knx\Scripts\python.exe'
    $runtimeArgs = @()
    if (-not (Test-Path -LiteralPath $runtime -PathType Leaf)) {
        if (Get-Command py.exe -CommandType Application -ErrorAction SilentlyContinue) {
            $runtime = 'py.exe'
            $runtimeArgs = @('-3')
        } elseif (Get-Command python.exe -CommandType Application -ErrorAction SilentlyContinue) {
            $runtime = 'python.exe'
        } else { throw 'Bitte Python ab 3.11 installieren und PowerShell neu öffnen.' }
    }
    $updateProgram = @'
# ASCII source for the Windows PowerShell 5.1 stdin pipe. No extra packages.
from pathlib import Path
import os, re, subprocess, sys, tempfile

root = Path(sys.argv[1]).resolve()
binary = sys.argv[2]
project = "DanielP-1337/virtual-braumeister-atxmega256a3-emulator"
remote = r"(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)"
allowed = re.compile(remote + re.escape(project) + r"(?:\.git)?/?", re.I)
env = dict(os.environ, GIT_TERMINAL_PROMPT="0", GCM_INTERACTIVE="Never",
           GIT_HTTP_LOW_SPEED_LIMIT="1", GIT_HTTP_LOW_SPEED_TIME="15")
if not env.get("GIT_SSH_COMMAND") and not env.get("GIT_SSH"):
    env["GIT_SSH_COMMAND"] = "ssh -o BatchMode=yes -o ConnectTimeout=8"

def git(*args, timeout=None, check=True):
    return subprocess.run([binary, *args], cwd=root, env=env, stdin=subprocess.DEVNULL,
                          capture_output=True, timeout=timeout, check=check)

def read(*args):
    return git(*args).stdout.decode("utf-8", "replace").strip()

def install():
    # git clone refuses a non-empty destination. Stage the complete checkout
    # first, so an unavailable network never leaves a half-initialized .git.
    url = "https://github.com/" + project + ".git"
    if root.name.lower() != project.split("/")[1].lower():
        sys.exit("Erststart nur im Ordner " + project.split("/")[1] + " m\u00f6glich.")
    allowed_files = {"start-knx-lab.ps1", "desktop.ini", "thumbs.db"}
    if any(not p.is_file() or p.name.lower() not in allowed_files for p in root.iterdir()):
        sys.exit("Weitere Dateien im Zielordner. Zum Erststart nur Start-KNX-Lab.ps1 dort ablegen.")
    print("Erststart: Lade das Projekt von GitHub (main) ...", flush=True)
    with tempfile.TemporaryDirectory(prefix=".knx-", dir=root) as tmp:
        stage = Path(tmp)
        clone = git("clone","--quiet","--branch","main",url,str(stage),check=False)
        if clone.returncode:
            sys.exit("Git-Klon fehlgeschlagen. Internet und Zugriff auf " + url + " pr\u00fcfen.")
        if not (stage / "scripts/knx/server.py").is_file() or not (stage / ".git").is_dir():
            sys.exit("Im heruntergeladenen Projekt fehlt der KNX-Server oder .git.")
        entries = sorted(stage.iterdir(),key=lambda p: p.name == ".git")
        if any(os.path.lexists(root / p.name) for p in entries):
            sys.exit("Namenskonflikt im Zielordner. Vorhandene Dateien bleiben erhalten.")
        # On Windows rename fails rather than replacing an existing target.
        for p in entries:
            p.rename(root / p.name)
    return "Erstinstallation abgeschlossen. main: " + read("rev-parse","--short=8","HEAD")

def update():
    if not os.path.lexists(root / ".git"):
        return install()
    if Path(read("rev-parse","--show-toplevel")).resolve() != root:
        return "Kein Git-Stammverzeichnis. Update entf\u00e4llt."
    if not allowed.fullmatch(read("remote","get-url","origin")):
        return "origin zeigt nicht auf das erwartete GitHub-Projekt. Kein automatischer Pull."
    if read("rev-parse","--abbrev-ref","HEAD") != "main":
        return "Aktiver Branch ist nicht main. Der lokale Stand bleibt erhalten."
    head = read("rev-parse","HEAD")
    print("Pr\u00fcfe GitHub (origin/main) ...", flush=True)
    try:
        # Only fetch here. Never interrupt a checkout because of a network timeout.
        git("fetch","--quiet","--no-tags","--no-recurse-submodules","--no-write-fetch-head",
            "origin","refs/heads/main:refs/remotes/origin/main",timeout=12)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        return "Git-Abruf fehlgeschlagen oder Zeitlimit erreicht. Verwende den lokalen Stand."
    target = read("rev-parse","refs/remotes/origin/main")
    if target == head:
        return "main ist aktuell (" + head[:8] + ")."
    if git("merge-base","--is-ancestor",head,target,check=False).returncode:
        return "Lokale Commits oder abweichender Verlauf. Kein automatischer Pull."
    gitdir = Path(read("rev-parse","--absolute-git-dir"))
    if any((gitdir / name).exists() for name in
           ("MERGE_HEAD","REVERT_HEAD","CHERRY_PICK_HEAD","rebase-apply","rebase-merge","sequencer","index.lock")):
        return "Ein anderer Git-Vorgang ist aktiv. Kein automatischer Pull."
    # Ignore unrelated untracked files such as the launcher and .venv-knx.
    if read("status","--porcelain","--untracked-files=no"):
        return "Lokale Datei\u00e4nderungen vorhanden. Kein automatischer Pull."
    added = git("diff","--name-only","--no-renames","--diff-filter=A","-z",head,target).stdout
    for item in added.split(b"\0"):
        if item and os.path.lexists(root / item.decode("utf-8")):
            return "Eine lokale Datei belegt einen neuen Projektpfad. Kein automatischer Pull."
    if read("symbolic-ref","HEAD") != "refs/heads/main" or read("rev-parse","HEAD") != head:
        return "Branch hat sich inzwischen ge\u00e4ndert. Bitte erneut starten."
    print("Aktualisiere main mit git pull --ff-only ...", flush=True)
    result = git("pull","--ff-only","--no-rebase","--no-autostash",
                 "--no-recurse-submodules","--no-tags","origin","main",check=False)
    if result.returncode:
        sys.exit("Git-Pull fehlgeschlagen. Bitte git status und git pull --ff-only origin main pr\u00fcfen.")
    return "main aktualisiert: " + head[:8] + " -> " + read("rev-parse","--short=8","HEAD")

try:
    print(update())
except OSError as error:
    sys.exit("Datei- oder Git-Fehler: " + str(error))
except subprocess.CalledProcessError:
    print("Git-Pr\u00fcfung nicht m\u00f6glich. Bitte git status und origin pr\u00fcfen.")
'@
    $updateProgram | & $runtime @runtimeArgs -I - $Root $gitExe.Source
    if ($LASTEXITCODE -ne 0) {
        throw 'Projekt konnte nicht eingerichtet oder aktualisiert werden. Bitte die Meldung darüber prüfen.'
    }
}

# Im Repository hat der Skriptpfad Vorrang vor dem aktuellen Arbeitsordner.
# Eine separate Kopie im Projektstamm bleibt für den Erststart verwendbar.
if (-not $RepoPath -and $PSScriptRoot -match '[\\/]scripts[\\/]knx$') {
    $RepoPath = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
}
if (-not $RepoPath) {
    $choices = @($PSScriptRoot, (Get-Location).Path, 'C:\Git\virtual-braumeister-atxmega256a3-emulator')
    foreach ($folder in $choices) {
        if (-not $folder) { continue }
        $hasServer = Test-Path -LiteralPath (Join-Path $folder 'scripts\knx\server.py') -PathType Leaf
        $isClone = Test-Path -LiteralPath (Join-Path $folder '.git')
        $isProjectFolder = (Split-Path -Path $folder -Leaf) -eq 'virtual-braumeister-atxmega256a3-emulator'
        if ($hasServer -or $isClone -or ($isProjectFolder -and (Test-Path -LiteralPath $folder -PathType Container))) {
            $RepoPath = $folder
            break
        }
    }
}
if (-not $RepoPath) {
    throw 'Launcher in C:\Git\virtual-braumeister-atxmega256a3-emulator legen oder -RepoPath angeben.'
}
$RepoPath = (Get-Item -LiteralPath $RepoPath).FullName
if ($ShowVersion) {
    Get-KnxLabTitle -Root $RepoPath
    return
}
if (-not $SkipUpdate) { Update-KnxRepository -Root $RepoPath }
foreach ($file in @('scripts\knx\server.py','scripts\knx\requirements.txt','scripts\build-pages.mjs','knx-network.html')) {
    if (-not (Test-Path -LiteralPath (Join-Path $RepoPath $file) -PathType Leaf)) {
        throw "KNX Virtual Lab unvollständig. Es fehlt $file in $RepoPath. Bitte den Git-Klon, den Branch main und die Update-Meldung prüfen."
    }
}
$labTitle = Get-KnxLabTitle -Root $RepoPath
if (-not (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue)) {
    throw 'Bitte Node.js 24 installieren und PowerShell neu öffnen.'
}
$nodeVersion = & node.exe --version
if ($LASTEXITCODE -ne 0) { throw 'Node.js konnte nicht gestartet werden.' }
if ($nodeVersion -notlike 'v24.*') { Write-Warning "Erkannt wurde Node.js $nodeVersion. Getestet ist Version 24." }

$addresses = @(Get-KnxWlanAddress | Sort-Object -Property IPv4 -Unique)
if ($addresses.Count -eq 0) {
    throw 'Keine aktive private WLAN-IPv4 gefunden. Bitte das Notebook mit dem Heim-WLAN verbinden.'
}
if ($WlanIP) {
    if ($WlanIP -notin $addresses.IPv4) { throw 'Die angegebene IP gehört zu keinem aktiven privaten WLAN-Adapter.' }
} elseif ($addresses.Count -eq 1) {
    $WlanIP = $addresses[0].IPv4
} else {
    Write-Host 'Mehrere WLAN-Adressen gefunden. Bitte die Adresse im Heimnetz wählen.'
    for ($i = 0; $i -lt $addresses.Count; $i++) {
        Write-Host ('[{0}] {1}  {2}' -f ($i+1),$addresses[$i].Adapter,$addresses[$i].IPv4)
    }
    $selection = 0
    $answer = Read-Host 'Nummer'
    if (-not [int]::TryParse($answer,[ref]$selection) -or $selection -lt 1 -or $selection -gt $addresses.Count) {
        throw 'Ungültige Auswahl.'
    }
    $WlanIP = $addresses[$selection-1].IPv4
}
$url = 'http://{0}:{1}/' -f $WlanIP,$Port
Write-Host "$labTitle   $url" -ForegroundColor Cyan
Write-Host 'Nur im vertrauten Heimnetz verwenden. Die Verbindung ist unverschlüsselt.'
$listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
foreach ($endpoint in $listeners) {
    if ($endpoint.Port -eq $Port -and $endpoint.Address.ToString() -in @($WlanIP,'0.0.0.0','::')) {
        throw "Port $Port ist belegt. Vorhandenen Server beenden oder einen anderen Port mit -Port wählen."
    }
}
$pythonExe = Initialize-KnxPython -Root $RepoPath
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# Die Netzwerk-App nur für diesen Prozess um die QR-Übernahme
# ergänzen. Keine Änderungen an den von Git verwalteten Dateien.
$serverProgram = @'
import ipaddress
from pathlib import Path
import secrets
import sys
from aiohttp import web

sys.path.insert(0, str(Path.cwd() / "scripts" / "knx"))
from server import create_app

# Only the browser reads the fragment. No secret in the module or HTTP request.
prefill = r"""
const finishKnxLaunch = (() => {
  const form = document.getElementById('join');
  const connect = document.getElementById('connect');
  let pending = false;

  // Run once per valid link, after firmware and form handlers are ready.
  function connectOnce() {
    if (!pending || !form || form.hidden || !connect || connect.disabled || !form.onsubmit) return;
    pending = false;
    connect.click();
  }

  function cancelLaunch() { pending = false; }
  form?.addEventListener('input', cancelLaunch);
  window.addEventListener('pagehide', cancelLaunch);

  function readCode() {
    const hash = location.hash;
    if (!hash.startsWith('#knx=')) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    cancelLaunch();
    const field = document.getElementById('code');
    const status = document.getElementById('connection');
    if (!form || form.hidden || !field || !status) return;
    // The notebook button marks its link. A plain QR link selects the button.
    const match = /^#knx=([0-9a-f]{12})(-actuator)?$/.exec(hash);
    if (!match) {
      status.textContent = 'Link ung\u00fcltig. Bitte das Labor erneut \u00f6ffnen oder den Code eingeben.';
      return;
    }
    const actuator = Boolean(match[2]);
    document.getElementById('type').value = actuator ? 'actuator' : 'button';
    document.getElementById('address').value = actuator ? '1.1.2' : '1.1.1';
    document.getElementById('group').value = '1/0/1';
    field.value = match[1];
    pending = true;
    connectOnce();
  }
  window.addEventListener('hashchange', readCode);
  readCode();
  return connectOnce;
})();
""".encode("ascii")

@web.middleware
async def qr_prefill(request, handler):
    response = await handler(request)
    if (request.path == "/web/knx-network.mjs" and response.status == 200
            and response.content_type == "text/javascript"):
        # The original module awaits all three AVR images before enabling Connect.
        response.body = prefill + response.body + b"\nfinishKnxLaunch();\n"
    return response

ip = ipaddress.IPv4Address(sys.argv[1])
port = int(sys.argv[2])
networks = ("127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
if not any(ip in ipaddress.ip_network(n) for n in networks) or not 1024 <= port <= 65535:
    raise ValueError("Private IPv4 and port 1024-65535 required")
url = f"http://{ip}:{port}/"
code = secrets.token_hex(6)
app = create_app(str(ip), port, code)
app.middlewares.append(qr_prefill)

# QR version 3-L, byte mode, mask 0. IPv4 URL with session fragment.
data = (url + "#knx=" + code).encode("ascii")
if not 1 <= len(data) <= 53:
    raise ValueError("URL length")
bits = "0100" + f"{len(data):08b}" + "".join(f"{c:08b}" for c in data) + "0000"
words = [int(bits[i:i+8], 2) for i in range(0, len(bits), 8)]
words += ([236, 17] * 28)[:55 - len(words)]

# Fifteen error correction bytes in GF(256).
def mul(a, b):
    result = 0
    while b:
        if b & 1:
            result ^= a
        a = (a << 1) ^ (0x11d if a & 128 else 0)
        b >>= 1
    return result

gen = [1]
root = 1
for _ in range(15):
    gen = [a ^ mul(b, root) for a,b in zip(gen + [0], [0] + gen)]
    root = mul(root, 2)
parity = [0] * 15
for word in words:
    factor = word ^ parity[0]
    parity = [a ^ mul(factor,b) for a,b in zip(parity[1:] + [0], gen[1:])]
stream = iter("".join(f"{c:08b}" for c in words + parity) + "0000000")

n = 29
grid = [[None] * n for _ in range(n)]
for cx,cy in [(3,3),(n-4,3),(3,n-4),(n-7,n-7)]:
    align = (cx == n-7)
    radius = 2 if align else 4
    for y in range(max(0,cy-radius), min(n,cy+radius+1)):
        for x in range(max(0,cx-radius), min(n,cx+radius+1)):
            d = max(abs(x-cx), abs(y-cy))
            grid[y][x] = int(d != 1 if align else d not in (2,4))
for i in range(8,n-8):
    grid[6][i] = grid[i][6] = 1 - i % 2
fmt = [(8,i) for i in range(6)] + [(8,7),(8,8),(7,8)] + [(i,8) for i in range(5,-1,-1)]
copy = [(n-1-i,8) for i in range(8)] + [(8,i) for i in range(n-7,n)]
for positions in (fmt,copy):
    for i,(x,y) in enumerate(positions):
        grid[y][x] = (0x77c4 >> i) & 1
grid[n-8][8] = 1
up = True
for right in [*range(n-1,7,-2),5,3,1]:
    for y in (range(n-1,-1,-1) if up else range(n)):
        for x in (right,right-1):
            if grid[y][x] is None:
                grid[y][x] = int(next(stream)) ^ int((x+y) % 2 == 0)
    up = not up
assert next(stream,None) is None
# Private stdout pipe to the launcher. No access code in process arguments.
print(f"KNX Virtual Lab  {url}  Sitzungscode {code}", flush=True)
print("/".join("".join(map(str,row)) for row in grid), flush=True)
web.run_app(app, host=str(ip), port=port, access_log=None, print=None)
'@

function Add-KnxLabel {
    param([string]$Caption,[int]$Y,[int]$Size,[string]$Color,[bool]$Bold = $false)
    $label = New-Object System.Windows.Forms.Label
    $label.SetBounds(14,$Y,432,($Size+12))
    $label.TextAlign = 'MiddleCenter'
    $label.ForeColor = [System.Drawing.ColorTranslator]::FromHtml($Color)
    $style = if ($Bold) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }
    $label.Font = [System.Drawing.Font]::new('Segoe UI',$Size,$style,[System.Drawing.GraphicsUnit]::Pixel)
    $label.Text = $Caption
    $form.Controls.Add($label)
}

function Wait-KnxPage {
    param([System.Diagnostics.Process]$Child,[string]$Address)
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    while ($watch.Elapsed.TotalSeconds -lt 12) {
        if ($Child.HasExited) { return $false }
        $reply = $null
        try {
            $request = [System.Net.WebRequest]::Create($Address)
            $request.Proxy = $null
            $request.AllowAutoRedirect = $false
            $request.Timeout = 750
            $reply = $request.GetResponse()
            if ([int]$reply.StatusCode -eq 200 -and -not $Child.HasExited) { return $true }
        } catch [System.Net.WebException] {
            if ($_.Exception.Response) { $_.Exception.Response.Close() }
        } finally {
            if ($reply) { $reply.Close() }
        }
        Start-Sleep -Milliseconds 150
    }
    return $false
}

$firewallStatus = 'Prüfung übersprungen'
if (-not $SkipFirewallCheck) {
    $selectedNic = $addresses | Where-Object { $_.IPv4 -eq $WlanIP } | Select-Object -First 1
    $firewallStatus = Confirm-KnxFirewall -TcpPort $Port -NicIndex $selectedNic.IfIndex
}
$firewallColor = '#855312'
if ($firewallStatus -eq 'Regel aktiv') { $firewallColor = '#10685B' }
Write-Host "Windows-Firewall (TCP $Port) – $firewallStatus"

$startInfo = New-Object System.Diagnostics.ProcessStartInfo
$startInfo.FileName = $pythonExe
$startInfo.WorkingDirectory = $RepoPath
$startInfo.Arguments = '-I -B -u - {0} {1}' -f $WlanIP,$Port
$startInfo.UseShellExecute = $false
$startInfo.CreateNoWindow = $true
$startInfo.RedirectStandardInput = $true
$startInfo.RedirectStandardOutput = $true
$startInfo.RedirectStandardError = $true
$startInfo.EnvironmentVariables['PYTHONIOENCODING'] = 'utf-8'
$startInfo.StandardOutputEncoding = [System.Text.Encoding]::UTF8
$startInfo.StandardErrorEncoding = [System.Text.Encoding]::UTF8

$server = $null
$form = $null
$timer = $null
$bitmap = $null
try {
    $server = [System.Diagnostics.Process]::Start($startInfo)
    $errorText = $server.StandardError.ReadToEndAsync()
    # ASCII-Quelltext über die Standardeingabe, unabhängig von der Konsolencodierung.
    $sourceBytes = [System.Text.Encoding]::ASCII.GetBytes($serverProgram + [Environment]::NewLine)
    $server.StandardInput.BaseStream.Write($sourceBytes,0,$sourceBytes.Length)
    $server.StandardInput.BaseStream.Close()
    $firstLine = $server.StandardOutput.ReadLineAsync()
    if (-not $firstLine.Wait(15000)) { throw 'Der Server meldet sich nicht. Bitte Node.js und Python prüfen.' }
    $line = $firstLine.Result
    $codeMatch = [regex]::Match([string]$line,'Sitzungscode\s+([0-9a-f]{12})\s*$')
    if (-not $codeMatch.Success -or -not $line.Contains($url)) {
        if ($server.WaitForExit(1500)) { throw ('Serverstart fehlgeschlagen. ' + $errorText.Result) }
        throw 'Kein Sitzungscode erhalten. Bitte die Projektversion prüfen.'
    }
    $sessionCode = $codeMatch.Groups[1].Value
    $qrLine = $server.StandardOutput.ReadLineAsync()
    if (-not $qrLine.Wait(5000)) { throw 'Keine QR-Daten vom lokalen Server erhalten.' }
    $rows = @(([string]$qrLine.Result) -split '/')
    if ($rows.Count -ne 29 -or ($rows -notmatch '^[01]{29}$')) {
        throw 'Der lokale QR-Code konnte nicht erstellt werden.'
    }
    $remainingOutput = $server.StandardOutput.ReadToEndAsync()
    if (-not (Wait-KnxPage -Child $server -Address $url)) {
        if ($server.HasExited) { throw ('Serverstart fehlgeschlagen. ' + $errorText.Result) }
        throw "Die Seite $url antwortet nicht. Bitte WLAN und Port prüfen."
    }
    Write-Host 'Server läuft. Zum Beenden das QR-Fenster schließen.' -ForegroundColor Green

    $form = New-Object System.Windows.Forms.Form
    $form.Text = $labTitle
    $form.AutoScaleMode = 'None'
    $form.ClientSize = [System.Drawing.Size]::new(460,594)
    $form.StartPosition = 'CenterScreen'
    $form.FormBorderStyle = 'FixedDialog'
    $form.MaximizeBox = $false
    $form.BackColor = [System.Drawing.Color]::White
    $form.Font = [System.Drawing.Font]::new('Segoe UI',15,[System.Drawing.FontStyle]::Regular,[System.Drawing.GraphicsUnit]::Pixel)

    Add-KnxLabel $labTitle 6 25 '#143B39' $true
    Add-KnxLabel 'Server läuft  ·  QR-Code scannen zum Verbinden' 44 14 '#146A59' $true
    Add-KnxLabel ("Firewall  ·  TCP $Port  ·  $firewallStatus") 67 12 $firewallColor
    # 29 x 29 Module plus vier weiße Module Rand auf jeder Seite.
    $bitmap = [System.Drawing.Bitmap]::new(259,259)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.Clear([System.Drawing.Color]::White)
        for ($y=0; $y -lt 29; $y++) {
            for ($x=0; $x -lt 29; $x++) {
                if ($rows[$y][$x] -eq '1') {
                    $graphics.FillRectangle([System.Drawing.Brushes]::Black,(($x+4)*7),(($y+4)*7),7,7)
                }
            }
        }
    } finally { $graphics.Dispose() }
    $picture = New-Object System.Windows.Forms.PictureBox
    $picture.SetBounds(100,89,259,259)
    $picture.AccessibleDescription = 'Verbindet den Taster 1.1.1 automatisch mit Gruppe 1/0/1. Bitte nicht weitergeben.'
    $picture.Image = $bitmap
    $form.Controls.Add($picture)
    Add-KnxLabel $url 348 18 '#143B39' $true
    Add-KnxLabel 'Sitzungscode für die manuelle Eingabe' 378 14 '#455E5D'

    # Gliederung nur zur Anzeige. Die Zwischenablage erhält alle zwölf Zeichen
    # ohne Leerzeichen und nur nach einem ausdrücklichen Klick.
    $codeLabel = New-Object System.Windows.Forms.Label
    $codeLabel.SetBounds(18,402,280,48)
    $codeLabel.TextAlign = 'MiddleCenter'
    $codeLabel.ForeColor = [System.Drawing.ColorTranslator]::FromHtml('#10685B')
    $codeLabel.Font = [System.Drawing.Font]::new('Consolas',29,[System.Drawing.FontStyle]::Bold,[System.Drawing.GraphicsUnit]::Pixel)
    $codeLabel.Text = $sessionCode -replace '^(.{4})(.{4})(.{4})$','$1 $2 $3'
    $form.Controls.Add($codeLabel)
    $copyButton = New-Object System.Windows.Forms.Button
    $copyButton.SetBounds(304,406,132,40)
    $copyButton.Text = 'Code kopieren'
    $copyButton.AccessibleDescription = 'Kopiert den Sitzungscode ohne Leerzeichen.'
    $copyButton.Add_Click({
        try {
            [System.Windows.Forms.Clipboard]::SetText($sessionCode)
            $copyButton.Text = 'Kopiert'
        } catch {
            $copyButton.Text = 'Code kopieren'
            [void][System.Windows.Forms.MessageBox]::Show('Zwischenablage nicht verfügbar. Den Code bitte ohne Leerzeichen eingeben.')
        }
    })
    $form.Controls.Add($copyButton)
    Add-KnxLabel 'Notebook: Schaltaktor 1.1.2    ·    Handy: Taster 1.1.1' 455 14 '#354F4E'
    Add-KnxLabel 'Gemeinsame Gruppe   1/0/1' 477 14 '#354F4E' $true
    Add-KnxLabel 'QR-Code und Sitzungscode bitte nicht weitergeben.' 499 12 '#855312'

    $openButton = New-Object System.Windows.Forms.Button
    $openButton.SetBounds(20,524,238,46)
    $openButton.Text = 'Labor im Browser öffnen'
    $openButton.FlatStyle = 'Flat'
    $openButton.BackColor = [System.Drawing.ColorTranslator]::FromHtml('#10685B')
    $openButton.ForeColor = [System.Drawing.Color]::White
    $openButton.AccessibleDescription = 'Verbindet den Schaltaktor 1.1.2 automatisch mit Gruppe 1/0/1.'
    $openButton.Add_Click({
        # Wie im QR-Code nur das URL-Fragment ergänzen. Die Anzeige behält die Basisadresse.
        $browserUrl = '{0}#knx={1}-actuator' -f $url,$sessionCode
        try { Start-Process -FilePath $browserUrl -ErrorAction Stop }
        catch { [void][System.Windows.Forms.MessageBox]::Show("Bitte $url im Browser öffnen und den Sitzungscode über die Schaltfläche 'Code kopieren' einfügen.") }
    })
    $form.Controls.Add($openButton)
    $stopButton = New-Object System.Windows.Forms.Button
    $stopButton.SetBounds(270,524,170,46)
    $stopButton.Text = 'Server beenden'
    $stopButton.Add_Click({ $form.Close() })
    $form.Controls.Add($stopButton)
    $form.ActiveControl = $openButton

    $timer = New-Object System.Windows.Forms.Timer
    $timer.Interval = 1000
    $timer.Add_Tick({ if ($server.HasExited) { $form.Close() } })
    $timer.Start()
    [void]$form.ShowDialog()
    if ($server.HasExited) { throw ('Server unerwartet beendet. ' + $errorText.Result) }
} finally {
    if ($timer) { $timer.Stop(); $timer.Dispose() }
    if ($server) {
        try {
            if (-not $server.HasExited) {
                # Das Windows-venv kann einen eigenen Python-Kindprozess starten.
                $taskKill = Join-Path $env:SystemRoot 'System32\taskkill.exe'
                if (Test-Path -LiteralPath $taskKill) {
                    & $taskKill /PID $server.Id /T /F | Out-Null
                }
                if (-not $server.HasExited) { $server.Kill() }
                if (-not $server.WaitForExit(3000)) { Write-Warning 'Serverprozess bitte prüfen.' }
            }
        } finally { $server.Dispose() }
    }
    if ($form) { $form.Dispose() }
    if ($bitmap) { $bitmap.Dispose() }
}
Write-Host 'KNX-Server beendet.'
