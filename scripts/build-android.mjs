import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const release = process.argv.includes("--release");
if (release && !process.env.STUDIOWAV_ANDROID_KEYSTORE)
  throw new Error("Set STUDIOWAV_ANDROID_KEYSTORE and signing passwords for a signed release. Use android:build for a separate debug app.");
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const args = [release ? ":app:assembleRelease" : ":app:assembleDebug", ":app:lint", "--no-daemon", "--max-workers=1"];
if (process.env.STUDIOWAV_ANDROID_ABIS) {
  if (!/^(arm64-v8a|x86_64|armeabi-v7a)(,(arm64-v8a|x86_64|armeabi-v7a))*$/.test(process.env.STUDIOWAV_ANDROID_ABIS))
    throw new Error("Unsupported Android ABI list.");
  args.push(`-PstudiowavAbis=${process.env.STUDIOWAV_ANDROID_ABIS}`);
}
const command = process.env.STUDIOWAV_GRADLE || (process.platform === "win32" ? "gradlew.bat" : "./gradlew");
const result = spawnSync(command, args, {
  cwd: path.resolve("android"), stdio: "inherit", shell: process.platform === "win32", windowsHide: true,
});
if (result.error) throw result.error;
if (result.status) process.exit(result.status ?? 1);
const variant = release ? "release" : "debug";
const source = `android/app/build/outputs/apk/${variant}/app-${variant}.apk`;
if (!existsSync(source)) throw new Error("The signed APK was not generated.");
const folder = `release/${version}/android`;
mkdirSync(folder, { recursive: true });
const name = `StudioWav-${version}-android${release ? "" : "-debug"}.apk`;
copyFileSync(source, `${folder}/${name}`);
const bytes = readFileSync(`${folder}/${name}`);
const sha256 = createHash("sha256").update(bytes).digest("hex");
writeFileSync(`${folder}/${name}.sha256`, `${sha256}  ${name}\n`);
console.log(JSON.stringify({ apk: `${folder}/${name}`, bytes: bytes.length, sha256, variant }, null, 2));
