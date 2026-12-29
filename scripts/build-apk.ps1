$ErrorActionPreference = "Stop"

$SdkDir = Join-Path $env:LOCALAPPDATA "Android\Sdk"
$BuildTools = Join-Path $SdkDir "build-tools\36.0.0"
$AndroidJar = Join-Path $SdkDir "platforms\android-34\android.jar"

$Root = Split-Path -Parent $PSScriptRoot
$AppDir = Join-Path $Root "android-app"
$BuildDir = Join-Path $AppDir "build"
$ResDir = Join-Path $AppDir "res"
$MipmapDir = Join-Path $ResDir "mipmap-xxxhdpi"
$GenDir = Join-Path $BuildDir "gen"
$ClassesDir = Join-Path $BuildDir "classes"
$DexDir = Join-Path $BuildDir "dex"

if (Test-Path $BuildDir) { Remove-Item $BuildDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $MipmapDir, $GenDir, $ClassesDir, $DexDir | Out-Null

# Copy app icon into standard densities for broad launcher/installer compatibility
foreach ($density in @("mipmap-mdpi", "mipmap-hdpi", "mipmap-xhdpi", "mipmap-xxhdpi", "mipmap-xxxhdpi")) {
  $dir = Join-Path $ResDir $density
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Copy-Item (Join-Path $Root "public\icons\icon-192.png") (Join-Path $dir "ic_launcher.png") -Force
}

$Aapt2 = Join-Path $BuildTools "aapt2.exe"
$D8 = Join-Path $BuildTools "d8.bat"
$ZipAlign = Join-Path $BuildTools "zipalign.exe"
$ApkSigner = Join-Path $BuildTools "apksigner.bat"

Write-Host "1) Compiling resources with aapt2..."
& $Aapt2 compile --dir $ResDir -o (Join-Path $BuildDir "res.zip")
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

Write-Host "2) Linking APK with aapt2..."
& $Aapt2 link -I $AndroidJar `
  --manifest (Join-Path $AppDir "AndroidManifest.xml") `
  --java $GenDir `
  -o (Join-Path $BuildDir "unsigned.apk") `
  (Join-Path $BuildDir "res.zip")
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "3) Compiling Java sources..."
$JavaFiles = @(Get-ChildItem (Join-Path $AppDir "src") -Recurse -Filter "*.java" | Select-Object -ExpandProperty FullName)
$GenFiles = @(Get-ChildItem $GenDir -Recurse -Filter "*.java" | Select-Object -ExpandProperty FullName)
$AllJava = @($JavaFiles + $GenFiles | ForEach-Object { "`"$_`"" })
& javac --release 11 -cp "`"$AndroidJar`"" -d "`"$ClassesDir`"" $AllJava
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

Write-Host "4) Converting bytecode to DEX with d8..."
$ClassFiles = @(Get-ChildItem $ClassesDir -Recurse -Filter "*.class" | Select-Object -ExpandProperty FullName)
& $D8 --lib $AndroidJar --output $DexDir $ClassFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

Write-Host "5) Adding classes.dex to APK..."
$UnsignedApk = Join-Path $BuildDir "unsigned.apk"
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($UnsignedApk, [System.IO.Compression.ZipArchiveMode]::Update)
[System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $DexDir "classes.dex"), "classes.dex") | Out-Null
$zip.Dispose()

Write-Host "6) Aligning APK..."
$AlignedApk = Join-Path $BuildDir "aligned.apk"
& $ZipAlign -f 4 $UnsignedApk $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

Write-Host "7) Signing debug APK..."
$DefaultAndroidKeystore = Join-Path $env:USERPROFILE ".android\debug.keystore"
$PersistentLocalKeystore = Join-Path $AppDir "debug.keystore"
if (Test-Path $DefaultAndroidKeystore) {
  $Keystore = $DefaultAndroidKeystore
} elseif (Test-Path $PersistentLocalKeystore) {
  $Keystore = $PersistentLocalKeystore
} else {
  $Keystore = $PersistentLocalKeystore
  $Keytool = Join-Path (Split-Path -Parent (Get-Command javac).Source) "keytool.exe"
  if (-not (Test-Path $Keytool)) {
    $Keytool = Get-ChildItem "C:\Program Files\Java" -Recurse -Filter "keytool.exe" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
  }
  & $Keytool -genkeypair -keystore $Keystore -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=CardPick Debug,O=CardPick,C=IN" | Out-Null
}
$FinalApk = Join-Path $BuildDir "CardPick.apk"
& $ApkSigner sign --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --ks $Keystore --ks-pass pass:android --key-pass pass:android --out $FinalApk $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "apksigner failed" }

Write-Host "8) Verifying signature..."
& $ApkSigner verify $FinalApk
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed" }

$SizeKb = [Math]::Round((Get-Item $FinalApk).Length / 1KB, 1)
Write-Host "SUCCESS! Built & signed: $FinalApk ($SizeKb KB)"
