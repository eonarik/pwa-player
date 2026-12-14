# Нативная сборка (Capacitor)

Один и тот же код собирается под браузер/PWA и под Android APK. Различие только в
слое доступа к файлам и в движке воспроизведения: ядро об этом не знает.

## Текущее состояние

| Слой            | Браузер                       | Android APK                  |
| --------------- | ----------------------------- | ---------------------------- |
| Файлы           | FSA (`localFiles/fsa.ts`)     | SAF (`localFiles/saf.ts`)    |
| Воспроизведение | `HtmlAudioEngine` (HTMLAudio) | Media3 (M3)                  |
| API             | `VITE_API_BASE_URL` (пусто)   | `.env.android.dev` / `.prod` |

## Адрес API

В браузере `VITE_API_BASE_URL` пустой: запросы идут на тот же origin, cookie и
vite-proxy работают как раньше.

В APK относительный путь не годится. `capacitor.config.ts` задаёт
`androidScheme: 'https'`, поэтому origin WebView это `https://localhost`, и
`/api/...` резолвится в сам телефон, а не в сервер. Нужен абсолютный адрес, он
подставляется на этапе сборки. Режимов два, адрес берётся из соответствующего
env-файла:

| Режим | Env-файл            | Адрес API               | Сборка              |
| ----- | ------------------- | ----------------------- | ------------------- |
| dev   | `.env.android.dev`  | сервер в локальной сети | `yarn cap:apk:dev`  |
| prod  | `.env.android.prod` | `https://cuei.ru`       | `yarn cap:apk:prod` |

Внутри обе команды вызывают `vite build --mode android.dev|android.prod`, поэтому
Vite подхватывает нужный файл, и `cap sync android` копирует уже собранный `dist/`.

Режим dev требует, чтобы машина и телефон были в одной сети, и годится только для
debug-сборки: сервер поднят по https с самоподписанным сертификатом из
`server/certs`, а debug-сборка этот сертификат принимает (см. ниже).

### Сертификат dev-сервера

WebView не доверяет самоподписанному сертификату: TLS handshake падает с
`net_error -202` (`ERR_CERT_AUTHORITY_INVALID`), запрос отменяется и в DevTools
висит как `cancelled`. В UI это выглядит как «Сервер недоступен» у плагинов,
хотя сервер отвечает (`curl` без `-k` падает по той же причине).

Сертификат `server/certs` - CA:TRUE с SAN `localhost`, `127.0.0.1` и адресом
машины в сети, поэтому дело только в доверии. В debug-сборке
`MainActivity.trustDevServerCertificate()` (проверка `FLAG_DEBUGGABLE`) подменяет
`BridgeWebViewClient` на подкласс, который в `onReceivedSslError` вызывает
`handler.proceed()`. Колбэк приходит и на fetch/XHR, поэтому пропуск TLS
действует для всех запросов WebView. Release-сборка проверяет сертификат как
обычно.

Устанавливать сертификат на телефон не нужно: user CA WebView всё равно не
принимает при `targetSdk 36`.

### Mixed content

http-адрес сервера в dev-режиме не годится: origin WebView `https://localhost`
режет такой запрос как mixed content ещё до отправки.

Флаг `android.allowMixedContent` читает нативный Capacitor из
`assets/capacitor.config.json`, а не из JS-бандла, поэтому он задаётся в
`capacitor.config.ts` и зависит от режима сборки. В обоих режимах он `false`:
адрес API по https. Флаг остаётся резервом на случай http-сервера.

| Режим | `CAP_ALLOW_MIXED_CONTENT` | `allowMixedContent` |
| ----- | ------------------------- | ------------------- |
| dev   | `false`                   | `false`             |
| prod  | `false`                   | `false`             |

Механика: скрипты сборки выставляют `CAP_MODE`, `capacitor.config.ts` читает его и
через `scripts/androidEnv.ts` подгружает соответствующий `.env.android.*`. CLI не
передаёт mode в конфиг, поэтому файл читается вручную (`loadEnv(mode, cwd, '')`,
префикс пустой: нужны и `VITE_*`, и `CAP_*`).

Без `CAP_MODE` конфиг берётся со значениями по умолчанию, `allowMixedContent:
false`: ручной `cap sync` не должен менять нативные настройки.

## Авторизация Яндекса

В браузере и PWA вход живёт в cookie-сессии на сервере: OAuth идёт редиректом и
заканчивается на `/?auth=ok`.

В APK OAuth внутри WebView не проходит. `server.allowNavigation` не помогает:
`BridgeWebViewClient.shouldOverrideUrlLoading` отдаёт навигацию во внешний
браузер (`Bridge.launchIntent`) для любого origin вне `appAllowNavigationMask`,
а cookie `connect.sid` остаётся там же и до WebView не достаёт. Поэтому в APK
результат входа передаётся диплинком с одноразовым кодом, а дальше сервер
авторизует по Bearer-токену.

### Схема

```
APK -> GET /api/auth/yandex/start?redirect_uri=ru.cuei.player://oauth/yandex/callback
     -> Яндекс OAuth (state, PKCE)          <- сессия, cookie остаются в браузере
     -> GET /api/auth/yandex/callback       <- сервер создаёт одноразовый код
     -> ru.cuei.player://oauth/yandex/callback?code=...
     -> POST /api/auth/exchange { code }    <- сервер отдаёт accessToken
     -> запросы к API с Authorization: Bearer
```

- `redirect_uri` уходит серверу только при `isNativePlatform()`. Веб-ветка идёт
  прежним путём: без query-параметра, редирект на `/?auth=ok`.
- Схема диплинка одна на всё приложение, провайдера различает путь:
  `ru.cuei.player://oauth/<provider>/callback`. Новый провайдер - новый путь,
  `intent-filter` в манифесте не меняется.
- Код живёт 60 секунд и гасится после обмена (`server/src/core/oauthHandoff.js`).
  Хранилище намеренно не в `req.session`: код читает другой клиент.
- `refreshToken` клиенту не отдаётся и остаётся на сервере. Истёкший токен
  означает повторный вход.
- `Authorization: Bearer` подставляет `server/src/core/middleware/bearerToken.js`
  в `req.user`, сессия при этом в приоритете. `requireSession` правок не требует.
- Вход проверяет `AuthService.me()`: под APK к `/api/auth/me` уходит Bearer из
  `loadAnyOAuthToken()`, при сетевой ошибке и 5xx вход считается живым, пока
  локальный токен не истёк, `authenticated: false` приходит только на 4xx.
- Статус карточки на главной меняется по `registryVersion`: после OAuth
  `applyOAuthResult` сбрасывает флаг отключения, ядро инкрементит версию
  реестра, `usePluginsList` перечитывает `plugin.isDisconnected()`.

### Хранение токена

`src/services/auth/oauthTokenStore.ts` пишет токен в `localStorage` только под
APK: вне нативной оболочки стор всегда пуст, и `getAuthHeaders()` возвращает
`{}`. Заголовки подставляет `YandexDiskService.getAuthHeaders()`, их
`ApiClient.safeFetch` добавляет к каждому запросу.

Согласованное ограничение: в APK access-токен лежит в `localStorage` и доступен
JS приложения. `refreshToken` туда не попадает.

### Доступ к Логиям

`yandex-self` защищён собственным паролем из `.settings.json`, поэтому
OAuth-токен его не заменяет: сервер держит отдельную self-сессию
(`req.session.selfAuth`). В APK cookie-сессии нет, и `POST
/api/yandex-self/auth` дополнительно возвращает self-токен. Клиент пишет его
в `localStorage` (`src/plugins/yandexSelf/selfTokenStore.ts`) и присылает
заголовком `X-Self-Token`, который `ApiClient.safeFetch` добавляет к каждому
запросу плагина.

Для `/api/yandex-self/download` токен идёт параметром `?token=`: адрес
становится `src` у `<audio>`, а теги заголовки не отправляют. Cookie-сессия
в приоритете, поэтому в браузере и PWA ничего не меняется.

### Проверка redirect_uri

`/api/auth/yandex/start` отдаёт 302 с `redirect_uri` в query, поэтому итоговое
значение видно до авторизации:

```bash
curl -sS -o /dev/null -D - "https://cuei.ru/api/auth/yandex/start" | grep -o "redirect_uri=[^&]*"
```

| Что в `redirect_uri`          | Вывод                                                        |
| ----------------------------- | ------------------------------------------------------------ |
| `https%3A%2F%2Fcuei.ru%2F...` | прокси передал `X-Forwarded-Proto: https`                    |
| `http%3A%2F%2Fcuei.ru%2F...`  | nginx не ставит `X-Forwarded-Proto`, а `trust proxy` включён |
| `redirect_uri` отсутствует    | запрос не дошёл до маршрута авторизации                      |

Вариант с `http://` Яндекс отклонит: в настройках приложения зарегистрирован
`https://cuei.ru/...`. Лечится `proxy_set_header X-Forwarded-Proto $scheme` в
конфиге nginx, перезапуск бэкенда не нужен.

### Веб-вход в dev-режиме

Яндекс не принимает `http://` в `redirect_uri`, поэтому dev-сервер фронта поднят
по https на том же сертификате, что и API (`server/certs`). Адрес callback для
веба задаёт `YANDEX_REDIRECT_URI_WEB`
(`https://localhost:5173/api/auth/yandex/callback`): запрос идёт через
vite-proxy, поэтому `connect.sid` ставится на `localhost` и возвращается тем же
браузером, а state из сессии находится. Адрес нужно добавить в кабинет Яндекса
рядом с адресом APK, иначе после входа придёт `invalid_request`.

Сертификат самоподписанный: при первом заходе на `https://localhost:5173` браузер
просит подтверждение, дальше сессия и cookie работают как обычно.

### Ограничение dev-режима

Origin WebView это `https://localhost`, а сервер в dev-режиме
`https://<ip>:3000`: разные сайты, значит cookie `connect.sid` между ними не
ходит. Bearer-путь от cookie свободен, поэтому в dev-режиме APK-вход проверяем
целиком. Нужен только `FRONTEND_ORIGIN` с `https://localhost`, иначе ответ будет
`500 Not allowed by CORS`.

Проверка попадания адреса в бандл:

```bash
grep -ho "https\?://[^\"']*api[^\"']*\|https://cuei\.ru" dist/assets/*.js | sort -u
```

Сервер при этом должен принимать origin `https://localhost`. В `server/.env`
`FRONTEND_ORIGIN` перечисляет всех клиентов:
`https://cuei.ru,https://www.cuei.ru,https://localhost,http://localhost:5173`.
Origin сайта там обязателен: браузерный POST присылает `Origin: https://cuei.ru`
даже same-origin, и без него ответ тоже будет `500 Not allowed by CORS`.

Значение читается только при старте процесса, поэтому после правки `.env` нужен
перезапуск: `pm2 restart cuei-backend`.

Проверка заголовков с любой машины:

```bash
curl -sS -o /dev/null -D - -H "Origin: https://localhost" https://cuei.ru/api/health
```

| Что видно                                     | Причина                                          |
| --------------------------------------------- | ------------------------------------------------ |
| `500 Not allowed by CORS`                     | `https://localhost` нет в `FRONTEND_ORIGIN`      |
| `Access-Control-Allow-Origin: http://cuei.ru` | заголовок подменяет фронт-вебсервер, а не бэкенд |
| нет заголовка и статус 200                    | запрос не дошёл до `cors`-middleware             |

Бэкенд ставит только `*` (hls-proxy) или ничего, поэтому любое конкретное значение
приходит с фронт-вебсервера: там `add_header Access-Control-Allow-Origin`.
Правки в `server/.env` на это не влияют, конфиг nginx нужно менять отдельно.

Сервер в APK не упаковывается: внутри только клиент (`assets/public`, то есть
`dist/`) и нативный плагин `LocalFs`. Оффлайн-ядро (SAF, сканирование, обложки,
плейлисты в IndexedDB) работает без сервера, сервер нужен плагинам: Звук, Радио,
Подкасты, Яндекс.Диск, авторизация, обратная связь, телеметрия. Локальный сервер
на устройстве отложен до отдельного этапа.

Нативный слой определяется в рантайме по наличию `window.Capacitor`:

```ts
import { isNativePlatform } from '@/services/platform';
```

`initLocalFiles()` (composition root) выбирает адаптер по платформе: SAF-модуль
подгружается лениво, поэтому `@capacitor/core` не попадает в браузерный бандл
(в APK он лежит отдельным чанком `assets/saf-*.js`).

Ссылки на папки и файлы opaque: `token` разбирает только выдавший их адаптер
(`canHandleDir`/`canHandle`). Проверка нужна там, где ссылка приходит из
персистенса «как есть» - это `DownloadSpaceService`, у него собственное
хранилище в IndexedDB, мимо реестра адаптеров.

В самом реестре проверка не нужна: каждый адаптер нормализует токен в своём
`savedDirs()`, поэтому его результат по построению принадлежит ему.

Важное следствие для нативного слоя: `LocalFs.savedDirs()` обязан возвращать
`documentId` наравне с `uri`. Корень SAF-дерева хранится в SharedPreferences
только как `uri`, а `documentId` выводится через `SafTree.treeDocumentId()`.
Если поле потерять, восстановленная папка получит токен без `documentId`, и
любой переход в неё упадёт на разборе токена.

### Цена вызова адаптера

Каждый вызов `LocalFs.*` - это переход через мост Capacitor с сериализацией
JSON, а `readChunk` переносит ещё и base64. Обход библиотеки обязан это
учитывать:

- метаданные трека берутся из имени (`guessMetadataFromFilename`), содержимое
  файла для этого не читается; ID3 разбирает `useAutoActions` для отдельных
  треков;
- размер берётся из листинга (`LocalEntry.size`), а не чтением файла;
- `findCoverInDirectory` получает готовый листинг, а не делает второй `list()`;
- дочерние каталоги обходятся параллельно - узкое место это латентность
  адаптера, а не процессор.

Симптом нарушения: лог забит `LocalFs.readChunk` при простом открытии папки.

Гвард PWA (`components/common/PwaInstallGuard.vue`) на нативной платформе не
рендерит предложение установить приложение.

## Конфигурация

`capacitor.config.ts`:

| Поле                        | Значение         | Зачем                                                    |
| --------------------------- | ---------------- | -------------------------------------------------------- |
| `appId`                     | `ru.cuei.player` | package id в APK                                         |
| `webDir`                    | `dist`           | результат `yarn build-only`                              |
| `server.androidScheme`      | `https`          | secure context: cookies `SameSite=None`, Web Crypto, HLS |
| `android.allowMixedContent` | `false`          | адрес API по https, mixed content не возникает           |

Версия пакета `@capacitor/*` закреплена на ветке 8: CLI 9 требует Node >= 24,
а проект работает на Node 22.

## Сборка

```bash
# APK против сервера в локальной сети (debug)
yarn cap:apk:dev

# APK против боевого сервера (release)
yarn cap:apk:prod

# Только пересобрать web и синхронизировать android/
yarn cap:sync:dev
```

Требования окружения:

- JDK 21 (`JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64`)
- Android SDK в `~/Android/Sdk`, установлены `platforms;android-36` и
  `build-tools;36.0.0` (Capacitor 8 компилируется под compileSdk 36)
- `android/local.properties` с `sdk.dir=<путь к SDK>` (в `.gitignore`)

Артефакт dev: `android/app/build/outputs/apk/debug/app-debug.apk`.

### Подпись и публикация

`android/app/build.gradle` не задаёт `signingConfig` для `release`, поэтому
`yarn cap:apk:prod` выдаёт неподписанный
`android/app/build/outputs/apk/release/app-release-unsigned.apk`: установить его
нельзя. `yarn apk:prod` собирает APK, подписывает его и кладёт в статику фронта:

```bash
# сборка release APK, подпись и public/assets/android
yarn apk:prod

# только публикация уже собранного APK
yarn apk:publish
```

Скрипт `scripts/publishApk.mjs` берёт `zipalign` и `apksigner` из самого свежего
`build-tools` (`ANDROID_HOME`, `ANDROID_SDK_ROOT` или `~/Android/Sdk`). Ключ
подписи: `ANDROID_KEYSTORE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`
и опциональный `ANDROID_KEY_PASSWORD`. Без них используется отладочный
`~/.android/debug.keystore` (пароль `android`, алиас `androiddebugkey`).

Отладочная подпись: обновлять по ней опубликованную сборку нельзя, для теста на
устройстве годится. Если в `build.gradle` появится release `signingConfig`,
Gradle выдаст `app-release.apk`, и скрипт опубликует его без повторной подписи.

В `public/assets/android` остаются два файла: `cuei-<версия>.apk` и
`cuei-latest.apk` (тот же пакет под постоянным адресом), старые версии
удаляются. Vite переносит каталог в `dist/assets/android`. В браузере
`SettingsAbout` показывает ссылку `/assets/android/cuei-latest.apk`: файл
проверяется HEAD-запросом, поэтому без опубликованного APK кнопка не появляется,
а в самом APK ссылки нет. Пакеты в git не попадают (`.gitignore`).

### Раздача APK через nginx

CORS для ссылки на APK не нужен: файл лежит на том же origin, что и фронт
(`https://cuei.ru/assets/android/cuei-latest.apk`), а `HEAD`-запрос и атрибут
`download` для same-origin заголовков `Access-Control-*` не требуют.
На VDS достаточно, чтобы nginx отдавал каталог как статику:

```nginx
# /etc/nginx/mime.types, блок types: тип для .apk (один раз на сервер)
application/vnd.android.package-archive apk;

# sites-available/cuei.ru
location /assets/android/ {
    try_files $uri =404;                  # не отдавать index.html вместо APK
    add_header Cache-Control "no-cache";  # cuei-latest.apk всегда свежий
}
```

Если править `/etc/nginx/mime.types` нельзя, тип задаётся локально
`types { application/vnd.android.package-archive apk; }` внутри
`location /assets/android/` (других типов в каталоге нет). Без этого nginx
отдаст `application/octet-stream`: скачивание работает, но это не тот MIME.

`try_files $uri =404` важен: при общем SPA-fallback `try_files $uri /index.html`
отсутствующий APK вернёт 200 с HTML, HEAD-проверка покажет кнопку, а скачается
`index.html`. Проверка на сервере:

```bash
curl -sI https://cuei.ru/assets/android/cuei-latest.apk | head -6
# ожидаем: HTTP/2 200, content-type: application/vnd.android.package-archive,
# content-length около размера APK
```

Если APK когда-нибудь переедет на другой origin (CDN, Object Storage), тогда
CORS понадобится: `Access-Control-Allow-Origin: https://cuei.ru` и
`Access-Control-Allow-Methods: GET, HEAD, OPTIONS` (preflight для `HEAD` не
отправляется, так как это простой метод), плюс
`Content-Disposition: attachment; filename="cuei.apk"`, потому что атрибут
`download` для cross-origin браузер игнорирует.

Подпись и проверка вручную:

```bash
cd android/app/build/outputs/apk/release
BT=$HOME/Android/Sdk/build-tools/36.0.0
$BT/zipalign -p -f 4 app-release-unsigned.apk app-release-aligned.apk
$BT/apksigner sign --ks ~/.android/debug.keystore --ks-pass pass:android \
  --key-pass pass:android --ks-key-alias androiddebugkey \
  --out app-release-prod.apk app-release-aligned.apk
$BT/apksigner verify --print-certs app-release-prod.apk
```

Пакет и `versionCode` те же, что у dev-сборки, поэтому `adb install -r` ставит
release поверх dev с сохранением данных.

Проверка содержимого собранного APK:

```bash
# адрес API в бандле: должен быть только боевой
unzip -p app-release-prod.apk 'assets/public/assets/*.js' \
  | grep -o 'https://cuei\.ru\|192\.168\.[0-9.]*' | sort -u

# режим WebView
unzip -p app-release-prod.apk assets/capacitor.config.json
```

## Версия APK

`versionCode` и `versionName` в `android/app/build.gradle` читаются из
`package.json`, поэтому версионировать релизы нужно в одном месте:

```groovy
def appPkg = new groovy.json.JsonSlurper().parseText(file('../../package.json').text)
```

## Cleartext

По умолчанию в Android 8+ cleartext-трафик запрещён. Dev-сервер поднят по https,
поэтому cleartext в APK не нужен. Разрешения оставлены как резерв на случай,
если сервер временно поднимают по http:

- `android/app/src/debug/AndroidManifest.xml` - `android:usesCleartextTraffic="true"`,
  только debug;
- `android/app/src/main/res/xml/network_security_config.xml` - cleartext для
  адреса dev-сервера (сейчас `192.168.0.105`). Файл лежит в `main`, поэтому
  действует и в release; при смене адреса его нужно править вместе с
  `.env.android.dev`.

В release-сборке сервер должен быть доступен по HTTPS.

## Линтер

`eslint.config.ts` игнорирует `android/**` (генерируемый Gradle код и
`native-bridge.js` в build-артефактах) и `capacitor.config.ts`.

## SAF-плагин `LocalFs`

Нативный слой: `android/app/src/main/java/ru/cuei/player/localfs/`, регистрируется
в `MainActivity.registerPlugin`.

| Класс           | Ответственность                                         |
| --------------- | ------------------------------------------------------- |
| `LocalFsPlugin` | Мост Capacitor, `@PluginMethod` + `@ActivityCallback`   |
| `SafTree`       | `DocumentsContract`: листинг, пути, создание и удаление |
| `SafStore`      | Сохранённые папки в `SharedPreferences`                 |
| `SafStreams`    | Открытые потоки по id, байты чанками в base64           |

Решения:

- Листинг одним курсором через
  `DocumentsContract.buildChildDocumentsUriUsingTree`, не `DocumentFile.listFiles()`:
  последний обходит дерево по запросу на каждый документ.
- Ссылка - пара `uri` (дерево из диалога) + `documentId` (документ внутри дерева).
  Строки переживают `structuredClone`, поэтому лежат в IndexedDB.
- Сохранённые папки хранит нативный слой, JS про них не знает.
- Разрешение persistable, выдаётся в момент `ACTION_OPEN_DOCUMENT_TREE`; повторного
  диалога в SAF нет, отозванный доступ - это `denied` и повторный выбор папки.
- Байты идут чанками по 256 КБ в base64 (`openRead`/`readChunk`/`closeRead`,
  `openWrite`/`writeChunk`/`closeWrite`): мост переносит только JSON, и файл не
  грузится целиком ни в память приложения, ни в WebView.

## Планы

- **M3**: нативный движок Media3, реализующий `PlaybackEngine`.
