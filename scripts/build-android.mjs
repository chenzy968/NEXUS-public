import {
  mkdir,
  readdir,
  readFile,
  writeFile,
  copyFile,
  access,
} from "node:fs/promises";
import { randomBytes, createHash } from "node:crypto";
import { join, resolve, delimiter } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = resolve(fileURLToPath(new URL("..", import.meta.url))),
  android = join(root, "mobile", "android"),
  tools = join(root, ".cache", "android-tools");
const run = (exe, args, env, cwd = root) =>
  new Promise((resolve, reject) => {
    const child = spawn(exe, args, {
      cwd,
      env,
      stdio: "inherit",
      windowsHide: true,
    });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(Error(`Android 构建命令失败（${code}）`)),
    );
  });
const jdk =
    process.env.JAVA_HOME ||
    join(
      tools,
      "jdk",
      (await readdir(join(tools, "jdk"), { withFileTypes: true })).find(
        (entry) => entry.isDirectory(),
      ).name,
    ),
  sdk = process.env.ANDROID_HOME || join(tools, "sdk");
const env = {
  ...process.env,
  JAVA_HOME: jdk,
  ANDROID_HOME: sdk,
  ANDROID_SDK_ROOT: sdk,
  GRADLE_USER_HOME: join(root, ".cache", "gradle-android"),
  PATH: join(jdk, "bin") + delimiter + process.env.PATH,
};
const dictationModel = "vosk-model-small-cn-0.22";
const dictationChecksum = "3af8b0e7e0f835ae9d414ce5df580237a3cfb08d586c9fbbb0f7ff29ad5b14ba";
const dictationAssets = join(root, ".cache", "android-dictation-assets");
const dictationMarker = join(dictationAssets, dictationModel, "uuid");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
if ((await readFile(dictationMarker, "utf8").catch(() => "")).trim() !== dictationChecksum) {
  const archive = join(tools, `${dictationModel}.zip`);
  const cached = await readFile(archive).catch(() => null);
  if (!cached || sha256(cached) !== dictationChecksum) {
    console.log("准备 Android 离线普通话模型…");
    const sources = [
      `https://alphacephei.com/vosk/models/${dictationModel}.zip`,
      `https://github.com/SymptomTech/notepad-assets/releases/download/v1.0/${dictationModel}.zip`,
    ];
    const downloads = new AbortController();
    try {
      const bytes = await Promise.any(sources.map(async (source) => {
        const response = await fetch(source, {signal:AbortSignal.any([downloads.signal, AbortSignal.timeout(180_000)])});
        if (!response.ok) throw Error(`语音模型下载失败（${response.status}）`);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (sha256(bytes) !== dictationChecksum) throw Error("语音模型校验失败。");
        return bytes;
      }));
      await mkdir(tools, {recursive:true});
      await writeFile(archive, bytes);
    } finally { downloads.abort(); }
  }
  await mkdir(dictationAssets, {recursive:true});
  await run("tar.exe", ["-xf", archive, "-C", dictationAssets], env);
  await writeFile(dictationMarker, dictationChecksum + "\n");
}
await writeFile(
  join(android, "local.properties"),
  "sdk.dir=" + sdk.replaceAll("\\", "/").replaceAll(":", "\\:") + "\n",
);
const privateDir = join(root, ".private", "android-signing"),
  properties = join(privateDir, "signing.properties"),
  keystore = join(privateDir, "nexus-release.jks");
try {
  await access(properties);
  await access(keystore);
} catch {
  await mkdir(privateDir, { recursive: true });
  try {
    await access(keystore);
    throw Error("签名证书已存在但配置缺失，请恢复原配置，不能替换证书。");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const password = randomBytes(32).toString("hex");
  await run(
    join(jdk, "bin", "keytool.exe"),
    [
      "-genkeypair",
      "-keystore",
      keystore,
      "-storetype",
      "JKS",
      "-storepass",
      password,
      "-keypass",
      password,
      "-alias",
      "nexus",
      "-keyalg",
      "RSA",
      "-keysize",
      "3072",
      "-validity",
      "10000",
      "-dname",
      "CN=NEXUS Personal, O=NEXUS, C=CN",
    ],
    env,
  );
  await writeFile(
    properties,
    `storeFile=${keystore.replaceAll("\\", "/")}\nstorePassword=${password}\nkeyPassword=${password}\nkeyAlias=nexus\n`,
    { mode: 0o600 },
  );
}
await run(
  "cmd.exe",
  [
    "/d",
    "/s",
    "/c",
    "gradlew.bat --no-daemon --max-workers=2 assembleRelease " +
      (process.env.NEXUS_ANDROID_QA === "1" ? "assembleDebug " : "") +
      "lintRelease",
  ],
  env,
  android,
);
const version = JSON.parse(
    await readFile(join(root, "mobile", "package.json"), "utf8"),
  ).version,
  output = join(root, "release", `NEXUS-Android-${version}.apk`);
await mkdir(join(root, "release"), { recursive: true });
await copyFile(
  join(android, "app", "build", "outputs", "apk", "release", "app-release.apk"),
  output,
);
const digest = createHash("sha256")
  .update(await readFile(output))
  .digest("hex");
await writeFile(
  output + ".sha256",
  `${digest}  NEXUS-Android-${version}.apk\n`,
);
console.log(`Android 安装包：${output}\nSHA256：${digest}`);
