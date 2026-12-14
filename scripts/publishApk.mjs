// scripts/publishApk.mjs
//
// Публикация release-APK в статике фронта.
//
// Gradle не задаёт release signingConfig, поэтому `yarn cap:apk:prod` оставляет
// неподписанный app-release-unsigned.apk. Скрипт подписывает его, кладёт файл в
// public/assets/android под именем с версией и дублирует как cuei-latest.apk.
// Vite переносит каталог в dist, а SettingsAbout показывает ссылку на
// /assets/android/cuei-latest.apk (только в вебе).
//
// Ключ подписи: ANDROID_KEYSTORE + ANDROID_KEYSTORE_PASSWORD + ANDROID_KEY_ALIAS
// (плюс опциональный ANDROID_KEY_PASSWORD). Без них используется отладочный
// ~/.android/debug.keystore.
//
// Использование:
//   yarn apk:prod     сборка APK и публикация
//   yarn apk:publish  публикация уже собранного APK

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const RELEASE_DIR = path.join(ROOT, 'android/app/build/outputs/apk/release');
const ALIGNED_APK = path.join(RELEASE_DIR, 'app-release-aligned.apk');
const SIGNED_APK = path.join(RELEASE_DIR, 'app-release-prod.apk');
const OUT_DIR = path.join(ROOT, 'public/assets/android');
const LATEST_NAME = 'cuei-latest.apk';

function fail(message) {
  console.error(`[publishApk] ${message}`);
  process.exit(1);
}

function readVersion() {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (typeof pkg.version !== 'string') fail('в package.json нет поля version');
  return pkg.version;
}

function compareVersions(a, b) {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Самый свежий build-tools, в котором есть zipalign и apksigner. */
function findBuildTools() {
  const sdkRoots = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(homedir(), 'Android/Sdk')].filter(
    Boolean,
  );

  for (const sdk of sdkRoots) {
    const dir = path.join(sdk, 'build-tools');
    if (!existsSync(dir)) continue;
    const versions = readdirSync(dir)
      .filter((name) => existsSync(path.join(dir, name, 'zipalign')) && existsSync(path.join(dir, name, 'apksigner')))
      .sort(compareVersions)
      .reverse();
    if (versions.length > 0) return path.join(dir, versions[0]);
  }

  return fail('не найден build-tools с zipalign и apksigner: задай ANDROID_HOME');
}

function signingKey() {
  const keystore = process.env.ANDROID_KEYSTORE;

  if (keystore) {
    const storePassword = process.env.ANDROID_KEYSTORE_PASSWORD;
    const alias = process.env.ANDROID_KEY_ALIAS;
    if (!storePassword || !alias) {
      fail('для ANDROID_KEYSTORE нужны ANDROID_KEYSTORE_PASSWORD и ANDROID_KEY_ALIAS');
    }
    return {
      path: keystore,
      storePassword,
      alias,
      keyPassword: process.env.ANDROID_KEY_PASSWORD ?? storePassword,
    };
  }

  const debugKeystore = path.join(homedir(), '.android/debug.keystore');
  if (!existsSync(debugKeystore)) {
    fail(`нет ${debugKeystore}: создай отладочный ключ или задай ANDROID_KEYSTORE`);
  }
  return {
    path: debugKeystore,
    storePassword: 'android',
    alias: 'androiddebugkey',
    keyPassword: 'android',
  };
}

function run(command, args, what) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) fail(`${what}: ${result.error.message}`);
  if (result.status !== 0) fail(`${what}: код ${result.status}`);
}

function signApk(unsignedPath) {
  const buildTools = findBuildTools();
  const key = signingKey();

  console.log(`[publishApk] подпись ключом ${key.path}`);
  run(path.join(buildTools, 'zipalign'), ['-p', '-f', '4', unsignedPath, ALIGNED_APK], 'zipalign');
  run(
    path.join(buildTools, 'apksigner'),
    [
      'sign',
      '--ks',
      key.path,
      '--ks-pass',
      `pass:${key.storePassword}`,
      '--ks-key-alias',
      key.alias,
      '--key-pass',
      `pass:${key.keyPassword}`,
      '--out',
      SIGNED_APK,
      ALIGNED_APK,
    ],
    'apksigner sign',
  );
  rmSync(ALIGNED_APK, { force: true });
  run(path.join(buildTools, 'apksigner'), ['verify', SIGNED_APK], 'apksigner verify');
}

function prepareSignedApk() {
  // Если в build.gradle появится release signingConfig, Gradle сам выдаст подписанный пакет.
  const gradleSigned = path.join(RELEASE_DIR, 'app-release.apk');
  if (existsSync(gradleSigned)) {
    console.log('[publishApk] использую подписанный Gradle app-release.apk');
    return gradleSigned;
  }

  const unsigned = path.join(RELEASE_DIR, 'app-release-unsigned.apk');
  if (!existsSync(unsigned)) {
    fail(`нет ${path.relative(ROOT, unsigned)}: сначала собери APK (yarn apk:prod)`);
  }

  // Подписываем заново: прошлый app-release-prod.apk мог быть собран из другой сборки.
  rmSync(SIGNED_APK, { force: true });
  signApk(unsigned);
  return SIGNED_APK;
}

function publish(apkPath) {
  const version = readVersion();
  const versionedName = `cuei-${version}.apk`;
  mkdirSync(OUT_DIR, { recursive: true });

  for (const name of readdirSync(OUT_DIR)) {
    if (name.endsWith('.apk') && name !== versionedName && name !== LATEST_NAME) {
      rmSync(path.join(OUT_DIR, name), { force: true });
    }
  }

  const target = path.join(OUT_DIR, versionedName);
  copyFileSync(apkPath, target);
  copyFileSync(target, path.join(OUT_DIR, LATEST_NAME));

  const size = (statSync(target).size / 1024 / 1024).toFixed(1);
  console.log(`[publishApk] ${path.relative(ROOT, target)} (${size} МБ)`);
  console.log(`[publishApk] ссылка на сайте: /assets/android/${LATEST_NAME}`);
}

publish(prepareSignedApk());
