# SkillForge

![Next.js](https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white) ![NestJS](https://img.shields.io/badge/NestJS-E0234E?logo=nestjs&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white) ![Prisma](https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white)

**Демо (фронтенд):** https://skillforge-rouge-six.vercel.app

Платформа для построения персональных дорожных карт обучения с зависимостями между этапами
и автоматическим пересчётом прогресса.

![Список дорожных карт](docs/screenshots/roadmaps-list.jpg)
![Дорожная карта с этапами и зависимостями](docs/screenshots/roadmap-detail.jpg)
![Публичный read-only просмотр](docs/screenshots/public-roadmap.jpg)

## Стек

- **Frontend**: Next.js 15 (App Router), TypeScript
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

1. **База данных.** Создайте бесплатный проект на [neon.tech](https://neon.tech), скопируйте
   pooled connection string.

2. **Переменные окружения.**

   ```bash
   cp .env.example .env
   ```

   Впишите `DATABASE_URL` из Neon и сгенерируйте секреты:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

   (по одному разу для `JWT_ACCESS_SECRET` и `JWT_REFRESH_SECRET`)

3. **Установка зависимостей** (из корня репозитория, npm workspaces):

   ```bash
   npm install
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

- Этапы (milestones) внутри дорожной карты могут зависеть друг от друга — этап нельзя
  отметить выполненным, пока не выполнены все его зависимости (проверяется на бэкенде,
  не только в UI).
- Прогресс дорожной карты пересчитывается автоматически как `done / total`.
- При создании этапа зависимости можно указывать только на уже существующие этапы —
  это исключает циклы по конструкции. Зависимости уже созданного этапа тоже можно менять
  (`PATCH /roadmaps/:id/milestones/:milestoneId/dependencies`) — здесь конструктивной
  защиты уже недостаточно, поэтому перед сохранением делается обход графа (DFS), чтобы
  отклонить любое изменение, которое замкнуло бы цикл.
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

Покрывают самое интересное: подсчёт прогресса и `unlocked`, блокировку завершения этапа
до выполнения зависимостей, обход графа на цикл при редактировании зависимостей,
хеширование пароля, ротацию refresh-токена и отзыв всех сессий при обнаружении подмены
токена.

## Авторизация

- Access-токен живёт в памяти на клиенте (не в `localStorage`, чтобы снизить риск XSS),
  15 минут.
- Refresh-токен — в httpOnly cookie с `path=/api/auth`, 30 дней, ротируется при каждом
  обновлении; повторное использование уже отработавшего refresh-токена отзывает все
  активные сессии пользователя.
