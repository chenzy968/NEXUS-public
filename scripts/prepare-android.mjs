import { mkdir, writeFile, readFile, stat } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";
const root = resolve(".cache/android-tools");
await mkdir(root, { recursive: true });
async function download(url, path) {
  try {
    if ((await stat(path)).size > 1000000) {
      console.log("Cached " + path);
      return;
    }
  } catch {}
  console.log("Downloading " + url);
  const response = await fetch(url, { signal: AbortSignal.timeout(600000) });
  if (!response.ok) throw Error(`Download failed: HTTP ${response.status}`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(path));
  console.log("Downloaded " + path);
}
await Promise.all([
  download(
    "https://aka.ms/download-jdk/microsoft-jdk-21-windows-x64.zip",
    join(root, "jdk.zip"),
  ),
  download(
    "https://dl.google.com/android/repository/commandlinetools-win-13114758_latest.zip",
    join(root, "commandline.zip"),
  ),
]);
execFileSync(
  "powershell",
  [
    "-NoProfile",
    "-Command",
    `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; if (-not (Test-Path -LiteralPath '${join(root, "jdk")}')) { [System.IO.Compression.ZipFile]::ExtractToDirectory('${join(root, "jdk.zip")}','${join(root, "jdk")}') }; if (-not (Test-Path -LiteralPath '${join(root, "sdk", "cmdline-tools", "latest", "bin", "sdkmanager.bat")}')) { [System.IO.Compression.ZipFile]::ExtractToDirectory('${join(root, "commandline.zip")}','${join(root, "unpack")}'); New-Item -ItemType Directory -Path '${join(root, "sdk", "cmdline-tools")}' -Force | Out-Null; $nexusToolSource=[System.IO.Path]::GetFullPath('${join(root, "unpack", "cmdline-tools")}'); $nexusToolTarget=[System.IO.Path]::GetFullPath('${join(root, "sdk", "cmdline-tools", "latest")}'); if (-not $nexusToolSource.StartsWith('${root}\\') -or -not $nexusToolTarget.StartsWith('${root}\\')) { throw 'Tool paths escaped workspace' }; Move-Item -LiteralPath $nexusToolSource -Destination $nexusToolTarget }`,
  ],
  { stdio: "inherit", windowsHide: true },
);
console.log("Android tool archives prepared in " + root);
