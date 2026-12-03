# Cloudflare Worker — настройка

Этот backend заменяет popup OAuth на серверный Authorization Code Flow + PKCE. Refresh token и Client Secret хранятся в Cloudflare KV/Secrets, а не в GitHub.

## A. Создать Worker и KV
1. Cloudflare Dashboard → Workers & Pages → Create → Worker. Название: income-tracker-api.
2. Storage & databases → Workers KV → Create namespace, например INCOME_TRACKER_SESSIONS.
3. Открой Worker → Settings → Bindings → Add → KV namespace. Variable name: SESSIONS. Выбери созданный namespace.
4. В Worker → Edit code вставь содержимое worker.js и нажми Deploy.

## B. Добавить переменные
Worker → Settings → Variables and Secrets:

**Variables:**
- FRONTEND_ORIGIN = https://kadrovik-mihey.github.io
- GOOGLE_REDIRECT_URI = https://ТВОЙ-WORKER.ТВОЙ-SUBDOMAIN.workers.dev/oauth/callback
- SPREADSHEET_ID = ID твоей Google Таблицы
- ALLOWED_EMAIL = твой Gmail (аккаунт из Test Users)

**Secrets (тип Secret):**
- GOOGLE_CLIENT_ID = OAuth Client ID из Google Cloud
- GOOGLE_CLIENT_SECRET = Client Secret этого же OAuth Client

Сохрани и Deploy.

## C. Изменить Google OAuth Client
Google Auth Platform → Clients → твой Web application client → Authorized redirect URIs: добавь точный GOOGLE_REDIRECT_URI целиком, включая /oauth/callback. В этом серверном потоке Authorized JavaScript origins не используются. Оставь External + свой Gmail в Test users, пока статус Testing. Google Sheets API должен быть включён.

## D. Подключить сайт
1. Скопируй базовый URL Worker, например https://income-tracker-api.ТВОЙ-SUBDOMAIN.workers.dev (без /oauth/callback).
2. Открой GitHub Pages → Настройка Google Таблицы → вставь URL Worker → Сохранить настройки.
3. Нажми Подключить Google. Должен произойти обычный переход на Google и обратно, без popup.

## Лист Google Sheets
Название вкладки: Доходы. Первая строка: id | date | amount | note | createdAt. Таблица должна оставаться приватной.

## Защита
OAuth state и PKCE S256 проверяются; Worker проверяет ALLOWED_EMAIL; refresh token хранится в KV; Client Secret хранится в Cloudflare Secret; API принимает запросы только с FRONTEND_ORIGIN и с bearer session token. Сессия живёт 30 дней. Не публикуй секреты в репозитории.
