# SkillForge

![Next.js](https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white) ![NestJS](https://img.shields.io/badge/NestJS-E0234E?logo=nestjs&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white) ![Prisma](https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white)

**Демо (фронтенд):** https://skillforge-rouge-six.vercel.app

Платформа для построения персональных дорожных карт обучения с зависимостями между этапами
и автоматическим пересчётом прогресса.

![Список дорожных карт](docs/screenshots/roadmaps-list.jpg)
![Дорожная карта с этапами и зависимостями](docs/screenshots/roadmap-detail.jpg)
![Публичный read-only просмотр](docs/screenshots/public-roadmap.jpg)

## Стек

- **Frontend**: Next.js 16 (App Router), TypeScript
- **Backend**: NestJS, JWT-авторизация (access + rotating refresh токены в httpOnly cookie),
  rate limiting (`@nestjs/throttler`)
- **БД**: PostgreSQL через Prisma
- **Валидация**: общие Zod-схемы в `packages/shared`, используются и на фронте, и на бэке

## Структура

```
apps/
  api/      NestJS backend
  web/      Next.js frontend
packages/
  shared/   Общие Zod-схемы и типы (@skillforge/shared)
```

## Быстрый старт

Потребуются Node.js 22.12+ (ветка 22) или Node.js 24+ и npm.

1. **База данных.** Создайте бесплатный проект на [neon.tech](https://neon.tech), скопируйте
   pooled connection string.

2. **Переменные окружения.**

   ```bash
   cp .env.example apps/api/.env
   ```

   Впишите `DATABASE_URL` из Neon и сгенерируйте секреты:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

   (по одному разу для `JWT_ACCESS_SECRET` и `JWT_REFRESH_SECRET`)

3. **Установка зависимостей** (из корня репозитория, npm workspaces):

   ```bash
   npm ci
   ```

4. **Миграция БД:**

   ```bash
   npm run prisma:migrate
   ```

5. **Запуск в двух терминалах:**

   ```bash
   npm run dev:api   # http://localhost:4000
   npm run dev:web   # http://localhost:3000
   ```

## Реализованная фича: движок дорожных карт

- Этап можно завершить после всех его зависимостей. Чтобы вернуть выполненный этап в работу,
  сначала верните в работу выполненные этапы, которые от него зависят. Новую незавершённую
  зависимость можно добавить после возврата этапа в работу. Эти правила проверяет API.
- Прогресс дорожной карты пересчитывается автоматически как `done / total`.
- При создании этапа зависимости можно указывать только на уже существующие этапы —
  это исключает циклы по конструкции. При редактировании API проверяет циклы обходом графа
  (DFS). Заголовок, описание и зависимости сохраняются в одной транзакции. Изменения графа
  и статусов одной карты последовательно получают блокировку её строки в PostgreSQL, чтобы
  каждая проверка учитывала результат предыдущей записи.
- Полный CRUD: создание/редактирование/удаление и дорожных карт, и отдельных этапов.
- **Публичные дорожные карты**: владелец переключает видимость (`PATCH /roadmaps/:id/visibility`),
  и карта становится доступна анонимно на `/public/roadmaps/:id` через отдельный
  контроллер без `JwtAuthGuard` (`GET /public/roadmaps/:id`) — только для чтения, без
  возможности редактирования.

## Тесты

Jest-юниты на бэкенде (`apps/api`), логика мокается на уровне `PrismaService`/`JwtService`
— без реальной БД:

```bash
npm run test -w apps/api
```

Playwright запускает собранные API и web на `localhost:34181` и `localhost:34180`.
Сценарии используют настоящий PostgreSQL и создают тестовые учётные записи, поэтому
укажите отдельную тестовую базу в `DATABASE_URL` и задайте тестовые `JWT_ACCESS_SECRET`
и `JWT_REFRESH_SECRET` в окружении. Пример команд для Bash:

```bash
npx playwright install chromium
npm run prisma:generate
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
export NEXT_PUBLIC_API_URL=http://localhost:34181
npm run build
npm run test:e2e
```

Проверки охватывают регистрацию, прохождение и публикацию карты, повтор загрузки после
сетевого сбоя, права доступа, отклонение циклов при параллельных правках и ротацию сессии.

## Авторизация

- Access-токен живёт в памяти на клиенте (не в `localStorage`, чтобы снизить риск XSS),
  15 минут.
- Refresh-токен хранится в httpOnly cookie с `path=/api/auth` 30 дней. Успешная ротация
  отзывает старый токен и сохраняет новый в одной транзакции. Повторный запрос с уже
  использованным токеном получает `401`. Несовпадение токена с сохранённым хешем вызывает
  отзыв активных refresh-токенов этой учётной записи.
