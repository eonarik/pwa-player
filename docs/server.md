# Сервер (Express)

## Структура модулей

```
server/src/
├── index.mjs              # Точка входа: middleware, маршруты, старт
├── modules.js             # mountModules() — сборка роутеров
├── core/                  # Ядро сервера
│   ├── session.js         # Express session middleware
│   ├── passport.js        # Стратегия Yandex OAuth (PKCE S256)
│   ├── routes.js          # OAuth маршруты
│   └── middleware/
├── metadata/              # Автопоиск метаданных
│   ├── routes.js          # GET /track-metadata
│   ├── similarity.js      # Токенно-триграммная метрика + NFC normalize
│   └── parseTitle.js      # Парсинг "Artist - Title" из имени файла
├── playlist-import/       # Импорт публичных плейлистов (Яндекс, Звук)
│   ├── routes.js          # GET /playlist?url=
│   ├── service.js         # Диспетчер по хосту ссылки
│   └── providers/         # yandex.js, zvuk.js
├── plugins/
│   ├── yandex/            # Яндекс.Диск
│   ├── yandex-self/       # Логии (text files, upload)
│   ├── zvuk/              # СберЗвук (search, stream)
│   ├── podcasts/          # Прокси RSS
│   ├── radio/             # Radio Browser API
│   ├── feedback/          # Обратная связь
│   ├── telemetry/         # Аналитика (JSONL)
│   └── hls-proxy/         # Прокси HLS манифестов и сегментов
└── shared/
    ├── audio.js           # audioExtensions Set
    ├── yandexApi.js       # Обёртка над Yandex Disk API
    ├── aliases.js         # Variant search для артистов
    ├── errors.js          # YandexApiError
    └── logger.js
```

## Маршруты сервера

### Core (prefix: `/api`)

| Method | Path                    | Описание                       |
| ------ | ----------------------- | ------------------------------ |
| GET    | `/auth/yandex/start`    | OAuth redirect на Яндекс       |
| GET    | `/auth/yandex/callback` | OAuth callback (PKCE exchange) |
| GET    | `/auth/me`              | Проверка авторизации           |
| POST   | `/auth/logout`          | Logout                         |
| GET    | `/health`               | Health check                   |

### Metadata (prefix: `/api`)

| Method | Path                                        | Описание                           |
| ------ | ------------------------------------------- | ---------------------------------- |
| GET    | `/track-metadata?artist=&title=&threshold=` | Поиск метаданных (iTunes + Deezer) |

Кэширует результаты на 24 часа. Rate limit для Deezer: 500ms.

### Yandex Disk (prefix: `/api/disk`)

| Method | Path                    | Описание                  |
| ------ | ----------------------- | ------------------------- |
| GET    | `/disk/resources?path=` | Список ресурсов в папке   |
| GET    | `/disk/download?path=`  | Скачивание файла (stream) |
| GET    | `/disk/text?path=`      | Чтение текстового файла   |
| PUT    | `/disk/text?path=`      | Запись текстового файла   |

Все маршруты требуют авторизации (`requireSession`).

### Yandex Self / Логии (prefix: `/api/yandex-self`)

| Method | Path                      | Описание                       |
| ------ | ------------------------- | ------------------------------ |
| POST   | `/yandex-self/auth`       | Авторизация (context:password) |
| POST   | `/yandex-self/logout`     | Logout                         |
| GET    | `/yandex-self/auth/check` | Проверка сессии                |
| GET    | `/yandex-self/resources`  | Список ресурсов                |
| GET    | `/yandex-self/download`   | Скачивание                     |
| GET    | `/yandex-self/text`       | Чтение текстового файла        |
| PUT    | `/yandex-self/text`       | Запись текстового файла        |
| POST   | `/yandex-self/folder`     | Создание папки                 |
| DELETE | `/yandex-self/resource`   | Удаление ресурса               |
| POST   | `/yandex-self/move`       | Перемещение                    |
| PUT    | `/yandex-self/upload`     | Загрузка файла                 |

Все маршруты, кроме `/auth`, `/logout` и `/auth/check`, требуют self-сессии.
В браузере она живёт в cookie (`req.session.selfAuth`). В APK cookie до WebView
не доходит, поэтому `POST /yandex-self/auth` дополнительно возвращает `token`:
клиент хранит его локально и присылает заголовком `X-Self-Token`. Для
`/download`, адрес которого становится `src` у `<audio>`, допускается
`?token=` (теги заголовки не отправляют). Self-токен живёт 30 дней, хранится
в памяти сервера и сбрасывается его перезапуском; cookie-сессия в приоритете.

### Zvuk (prefix: `/api/zvuk`)

| Method | Path                            | Описание                         |
| ------ | ------------------------------- | -------------------------------- |
| GET    | `/zvuk/search?q=&types=`        | Поиск треков/альбомов/артистов   |
| GET    | `/zvuk/metadata?artist=&title=` | СтRICT поиск для автоподстановки |
| GET    | `/zvuk/stream?id=`              | Прокси стрима (get stream URL)   |
| GET    | `/zvuk/health`                  | Проверка доступности токена      |

Заголовки: `x-zvuk-token` для аутентификации.

### Podcasts (prefix: `/api/podcasts`)

| Method | Path                   | Описание                                   |
| ------ | ---------------------- | ------------------------------------------ |
| GET    | `/podcasts/proxy?url=` | Прокси RSS-ленты (30MB limit, 15s timeout) |

### HLS Proxy (prefix: `/api`)

| Method | Path              | Описание                                                 |
| ------ | ----------------- | -------------------------------------------------------- |
| GET    | `/hls-proxy?url=` | Прокси HLS: переписывает манифест m3u8, стримит сегменты |

Переписывает относительные ссылки в m3u8 на `/api/hls-proxy?url=...`.

### Telemetry (prefix: `/api/telemetry`)

| Method | Path         | Описание            |
| ------ | ------------ | ------------------- |
| POST   | `/telemetry` | Приём JSONL-событий |

### Feedback (prefix: `/api/feedback`)

| Method | Path        | Описание                       |
| ------ | ----------- | ------------------------------ |
| POST   | `/feedback` | Обратная связь от пользователя |

### Playlist Import (prefix: `/api/import`)

| Method | Path             | Описание                                               |
| ------ | ---------------- | ------------------------------------------------------ |
| GET    | `/playlist?url=` | Публичный плейлист по ссылке (Яндекс Музыка, СберЗвук) |

Ответ: `{ name, tracks: [{ artist, title, album, duration }] }`.
Провайдеры выбираются по хосту ссылки: `music.yandex.ru/playlists/<id>` идёт в
`api.music.yandex.net` (без токена), `zvuk.com/playlist/<id>` — в GraphQL СберЗвука
(`getPlaylists` + `getPlaylistTracks`, страницы по 100, максимум 1000 треков, нужен
`ZVUK_TOKEN` или заголовок `x-zvuk-token`). Spotify и YouTube не поддерживаются.

Ошибка: `{ error, reason }`, где `reason` — машинная причина для показа в UI:

| reason                      | HTTP | Смысл                           |
| --------------------------- | ---- | ------------------------------- |
| `VALIDATION_ERROR`          | 400  | Пустой или неподдерживаемый url |
| `AUTH_ERROR`                | 401  | Не задан `ZVUK_TOKEN`           |
| `YANDEX_PRIVATE_OR_MISSING` | 404  | Плейлист приватный или удалён   |
| `ZVUK_PLAYLIST_NOT_FOUND`   | 404  | Плейлист приватный или удалён   |
| `YANDEX_NETWORK_ERROR`      | 502  | Яндекс Музыка недоступна        |
| `YANDEX_UPSTREAM_ERROR`     | 502  | Яндекс Музыка ответила ошибкой  |

Яндекс отдаёт `playlist-not-found` и для приватного, и для несуществующего плейлиста,
различить их без авторизации невозможно, поэтому причины объединены.

## CORS и cross-site cookie

CORS проверяется только при наличии заголовка `Origin`. Разрешённые origin
перечисляются в `FRONTEND_ORIGIN` через запятую, неизвестный даёт
`500 Not allowed by CORS`:

| Origin                  | Кто ходит                                         |
| ----------------------- | ------------------------------------------------- |
| `https://cuei.ru`       | веб: POST/PUT присылает `Origin` даже same-origin |
| `https://www.cuei.ru`   | веб по www-адресу, если он используется           |
| `https://localhost`     | APK: WebView Capacitor, `androidScheme: 'https'`  |
| `http://localhost:5173` | dev-сервер Vite                                   |

Значение читается при старте процесса, после правки нужен перезапуск:
`pm2 restart cuei-backend` (или `docker compose up -d backend`).

API из APK ходит с другого origin (`https://localhost` → `https://cuei.ru`),
поэтому cookie сессии должна быть cross-site: `CROSS_SITE_COOKIES=true` включает
`SameSite=None; Secure`, а без HTTPS браузер такую cookie не сохранит. Клиент
обязан отправлять запросы с `credentials: 'include'`.

`add_header Access-Control-Allow-*` во фронт-вебсервере для `/api/` ставить
нельзя: nginx перекроет заголовки бэкенда, и браузер отклонит ответ. Заголовки
CORS формирует только Express. Исключение — `hls-proxy`: он сам отдаёт
`Access-Control-Allow-Origin: *`, запросы идут без cookie.

```bash
# ожидаем 200, Access-Control-Allow-Origin: https://localhost
# и Access-Control-Allow-Credentials: true
curl -sS -o /dev/null -D - -H 'Origin: https://localhost' https://cuei.ru/api/health
```

## Запуск на проде

Сервер поднимается одним способом: либо pm2, либо docker compose. Два сразу дерутся
за порт 3000 и дают `EADDRINUSE`.

```bash
# pm2: cwd берётся из server/ecosystem.config.js, проверь, что путь совпадает
cd /var/www/cuei-player/pwa-player/server
pm2 start ecosystem.config.js --only cuei-backend
pm2 save && pm2 startup
pm2 logs cuei-backend --lines 50 --nostream

# docker compose (из корня репозитория)
docker compose up -d --build backend
docker logs --tail 50 cuei-backend
```

В Docker-образ попадает `server/` без `certs`, `.env`, сессий и спек
(`.dockerignore`), поэтому бэкенд в контейнере всегда поднимается по http, а TLS
и CORS задаются через `server/.env`:

```bash
FRONTEND_ORIGIN=https://cuei.ru,https://www.cuei.ru,https://localhost
CROSS_SITE_COOKIES=true
```

`docker compose restart` не перечитывает `env_file`, после правки `.env` нужен
`docker compose up -d --force-recreate backend`.

TLS на проде терминирует nginx, поэтому в `server/.env` нужен `HTTPS=false`, а каталог
`server/certs/` на прод не копируется. Иначе бэкенд поднимается по https на 3000,
nginx ходит по http и отдаёт 502 (`SSL_do_handshake` в error.log).

## Диагностика 502 и EADDRINUSE

| Симптом                                              | Причина                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------- |
| `EADDRINUSE` при старте                              | порт 3000 держит старый процесс: pm2, docker-proxy, nohup     |
| 502 от nginx                                         | за портом нет http-ответа: TLS-рассинхрон или упавший процесс |
| `pm2 list` пуст без sudo                             | pm2 работает под другим пользователем или PM2_HOME            |
| `Empty reply` на http и `handshake_failure` на https | бэкенд слушает TLS, клиент ходит http                         |

Последняя строка означает, что сервер поднялся по https, а nginx проксирует
`http://127.0.0.1:3000`. Проверить режим можно так: `curl http://127.0.0.1:3000/api/health`
должен вернуть json, `curl -k https://127.0.0.1:3000/api/health` в этом случае
падает на handshake. Лечится `HTTPS=false` в `server/.env` либо отсутствием
`server/certs` (TLS включает только `HTTPS=true` плюс пара сертификатов).

Признак успешного старта в логах: `[server] listening on http://localhost:3000`.
Если строки нет, процесс не дошёл до `listen`, и причина выше в выводе контейнера.

```bash
# кто держит 3000 и что это за процесс
sudo ss -ltnp | grep ':3000'
ps -eo pid,user,etime,cmd | grep -E 'node|docker-proxy' | grep -v grep
docker ps -a --format '{{.Names}}\t{{.Status}}\t{{.Ports}}'

# режим бэкенда в обход nginx: один из запросов должен дать 200
curl -sS -o /dev/null -w 'http %{http_code}\n' http://127.0.0.1:3000/api/health
curl -sk -o /dev/null -w 'https %{http_code}\n' https://127.0.0.1:3000/api/health

# pm2 под другим пользователем
pm2 list; sudo -i pm2 list; ls -la /root/.pm2 ~/.pm2

# почему nginx не достучался
sudo tail -30 /var/log/nginx/error.log
sudo nginx -T | grep -B2 -A6 'location /api'
```

`connect() failed (111: Connection refused)` значит за портом нет живого приложения,
часто docker-proxy держит порт, пока контейнер перезапускается.
`SSL_do_handshake() failed` значит рассинхрон http/TLS между nginx и бэкендом.

## Middleware

1. `cors` — разрешённые origin из `FRONTEND_ORIGIN`
2. `express.json()` — парсинг JSON (лимит 1MB)
3. `sessionMiddleware` — session store
4. `passport.initialize()` + `passport.session()` — сессии с OAuth
5. `metadataRouter` — маршруты метаданных
6. `yandexRoutes` — маршруты Яндекс.Диска
7. `feedbackRoutes` — обратная связь
8. `yaSelfRoutes` — Логии
9. `podcastsRoutes` — подкасты
10. `hlsProxyRoutes` — HLS прокси
11. `zvukRoutes` — СберЗвук
12. `telemetryRoutes` — телеметрия
13. `playlistImportRoutes` — импорт публичных плейлистов
14. Error handler — глобальная обработка ошибок

## Авторизация

Yandex OAuth 2.0 с PKCE (S256):

1. `/auth/yandex/start` → redirect на Яндекс с code_challenge
2. `/auth/yandex/callback` → обмен code на access_token + refresh_token
3. Passport хранит токены в сессии (`req.user.accessToken`)
4. Фронтенд получает `req.user` через cookie `connect.sid`

Адрес callback различается:

- `YANDEX_REDIRECT_URI` — вход из APK (внешний браузер) и общий запасной адрес;
- `YANDEX_REDIRECT_URI_WEB` — веб и PWA: callback приходит на origin фронта
  через vite-proxy, поэтому cookie `connect.sid` остаётся на том же хосте, что и
  приложение, и state из сессии находится.

Адрес выбирается на `/start` и живёт в `req.session.oauthCallbackURL`: при обмене
`code -> token` нужен ровно тот же `redirect_uri`, что ушёл в authorize. Оба
адреса должны быть зарегистрированы в кабинете Яндекса.
