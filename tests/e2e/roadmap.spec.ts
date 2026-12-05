import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";

const api = "http://localhost:34181/api";
const password = "Local-test-only-6xH8!";
const email = () => `${randomUUID()}@example.test`;

async function register(request: APIRequestContext) {
  const response = await request.post(`${api}/auth/register`, {
    data: { name: "Тестовый пользователь", email: email(), password },
  });
  expect(response.status()).toBe(201);
  return {
    access: (await response.json()).accessToken as string,
    cookie: response.headers()["set-cookie"].split(";")[0],
  };
}

test("the owner creates and completes a roadmap, then shares and unshares it", async ({
  page, browser,
}) => {
  await page.goto("/roadmaps");
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/register");
  await page.getByLabel("Имя").fill("Владелец карты");
  await page.getByLabel("Email").fill(email());
  await page.getByLabel("Пароль").fill(password);
  await page.getByRole("button", { name: "Создать аккаунт" }).click();
  await expect(page.getByRole("heading", { name: "Мои дорожные карты" })).toBeVisible();

  await page.getByLabel("Новая дорожная карта").fill("Сетевое программирование");
  await page.getByRole("button", { name: "Создать", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Сетевое программирование" })).toBeVisible();

  await page.getByLabel("Новый этап").fill("Первый этап");
  await page.getByLabel("Описание (необязательно)").fill("Основы протокола");
  await page.getByRole("button", { name: "Добавить этап" }).click();
  await page.getByRole("checkbox", { name: "Первый этап", exact: true }).check();
  await page.getByLabel("Новый этап").fill("Второй этап");
  await page.getByRole("button", { name: "Добавить этап" }).click();
  const first = page.getByRole("group", { name: "Первый этап" });
  const second = page.getByRole("button", { name: "Завершить: Второй этап" });
  await expect(second).toBeDisabled();

  await first.getByRole("button", { name: "Изменить" }).click();
  await first.getByRole("textbox", { name: "Заголовок этапа" }).fill("Несохранённое название");
  await first.getByLabel("Второй этап").check();
  await first.getByRole("button", { name: "Сохранить" }).click();
  await expect(first.getByRole("alert")).toContainText("создаст цикл");
  await first.getByRole("button", { name: "Отмена" }).click();
  await expect(first).toContainText("Основы протокола");
  await expect(page.getByText("Несохранённое название")).toHaveCount(0);
  await first.getByRole("button", { name: "Изменить" }).click();
  await expect(first.getByLabel("Заголовок этапа")).toHaveValue("Первый этап");
  await first.getByLabel("Описание этапа").clear();
  await first.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Основы протокола")).toHaveCount(0);

  await page.getByRole("button", { name: "Завершить: Первый этап" }).click();
  await expect(page.getByText("50%", { exact: true })).toBeVisible();
  await expect(second).toBeEnabled();
  await second.click();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Вернуть в работу: Первый этап" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "которые зависят от этого этапа" })).toBeVisible();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();
  const visitor = await browser.newPage();
  try {
    const publicUrl = page.url().replace("/roadmaps/", "/public/roadmaps/");
    await visitor.goto(publicUrl);
    await expect(visitor.getByRole("alert").filter({ hasText: "больше не публичная" })).toBeVisible();
    await page.getByRole("button", { name: "Сделать публичной" }).click();
    await expect(page.getByRole("link", { name: /\/public\/roadmaps\// })).toBeVisible();
    await visitor.reload();
    await expect(visitor.getByText("100%", { exact: true })).toBeVisible();
    await expect(visitor.getByRole("button", { name: "Изменить" })).toHaveCount(0);

    const publicPath = new URL(publicUrl).pathname;
    await visitor.route(`${api}${publicPath}`, (route) => route.abort(), { times: 1 });
    await visitor.reload();
    await expect(visitor.getByRole("alert").filter({ hasText: "Не удалось загрузить" })).toBeVisible();
    await visitor.getByRole("button", { name: "Повторить" }).click();
    await expect(visitor.getByText("100%", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Сделать приватной" }).click();
    await expect(page.getByRole("link", { name: /\/public\/roadmaps\// })).toHaveCount(0);
    await visitor.reload();
    await expect(visitor.getByRole("alert").filter({ hasText: "больше не публичная" })).toBeVisible();
  } finally {
    await visitor.close();
  }
});

test("roadmap writes enforce ownership and preserve a valid graph under simultaneous edits", async ({
  request,
}) => {
  const owner = await register(request);
  const other = await register(request);

  async function send(method: string, route: string, token?: string, data?: object) {
    return request.fetch(`${api}${route}`, {
      method, data, headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  }

  const created = await send("POST", "/roadmaps", owner.access, { title: "Graph checks" });
  expect(created.status()).toBe(201);
  const path = `/roadmaps/${(await created.json()).id}`;
  const another = await send("POST", "/roadmaps", owner.access, { title: "Another roadmap" });
  const anotherPath = `/roadmaps/${(await another.json()).id}`;

  async function addMilestone(path: string, title: string) {
    const response = await send("POST", `${path}/milestones`, owner.access, { title });
    expect(response.status()).toBe(201);
    return (await response.json()).id as string;
  }

  const a = await addMilestone(path, "First");
  const b = await addMilestone(path, "Second");
  const c = await addMilestone(path, "Third");
  const foreign = await addMilestone(anotherPath, "Foreign");
  const milestone = (id: string) => `${path}/milestones/${id}`;
  const deps = (id: string) => `${milestone(id)}/dependencies`;

  expect((await send("GET", path)).status()).toBe(401);
  expect((await send("GET", path, other.access)).status()).toBe(403);
  expect((await send("PATCH", milestone(a), other.access, { title: "Forbidden" })).status()).toBe(403);
  expect((await send("PATCH", `${path}/visibility`, other.access, { isPublic: true })).status()).toBe(403);
  expect((await send("DELETE", milestone(a), other.access)).status()).toBe(403);
  expect((await send("PATCH", deps(a), owner.access, { dependsOn: [foreign] })).status()).toBe(400);
  expect((await send("PATCH", deps(a), owner.access, { dependsOn: [a] })).status()).toBe(400);
  expect((await send("PATCH", deps(b), owner.access, { dependsOn: [a, a] })).status()).toBe(200);
  expect((await send("PATCH", deps(c), owner.access, { dependsOn: [b] })).status()).toBe(200);
  const invalid = await send("PATCH", milestone(a), owner.access, { title: "Changed", dependsOn: [c] });
  expect(invalid.status()).toBe(400);
  expect(await invalid.json()).toMatchObject({ message: expect.stringContaining("cycle") });
  expect((await send("PATCH", `${milestone(b)}/status`, owner.access, { status: "done" })).status()).toBe(400);
  const state = await (await send("GET", path, owner.access)).json();
  expect(state.milestones).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: a, title: "First", dependsOn: [] }),
    expect.objectContaining({ id: b, status: "pending", dependsOn: [a] }),
  ]));

  expect((await send("PATCH", `${milestone(a)}/status`, owner.access, { status: "done" })).status()).toBe(200);
  expect((await send("PATCH", `${milestone(b)}/status`, owner.access, { status: "done" })).status()).toBe(200);
  expect((await send("PATCH", `${milestone(a)}/status`, owner.access, { status: "pending" })).status()).toBe(400);
  const deleted = await send("DELETE", milestone(b), owner.access);
  expect(deleted.status()).toBe(200);
  expect((await deleted.json()).milestones).toContainEqual(
    expect.objectContaining({ id: c, dependsOn: [], unlocked: true }),
  );
  const unfinished = await send("PATCH", deps(a), owner.access, { dependsOn: [c] });
  expect(unfinished.status()).toBe(400);
  expect(await unfinished.json()).toMatchObject({ message: expect.stringContaining("unfinished") });
  expect((await send("PATCH", `${milestone(a)}/status`, owner.access, { status: "pending" })).status()).toBe(200);
  const outcomes = await Promise.all([
    send("PATCH", deps(a), owner.access, { dependsOn: [c] }),
    send("PATCH", deps(c), owner.access, { dependsOn: [a] }),
  ]);
  expect(outcomes.map((item) => item.status()).sort()).toEqual([200, 400]);
  expect((await send("DELETE", path, owner.access)).status()).toBe(204);
  expect((await send("DELETE", anotherPath, owner.access)).status()).toBe(204);

  const rotations = await Promise.all([
    request.post(`${api}/auth/refresh`, { headers: { Cookie: owner.cookie } }),
    request.post(`${api}/auth/refresh`, { headers: { Cookie: owner.cookie } }),
  ]);
  expect(rotations.map((item) => item.status()).sort()).toEqual([200, 401]);
  const replacement = rotations.find((item) => item.status() === 200)!;
  const cookie = replacement.headers()["set-cookie"].split(";")[0];
  expect(cookie).not.toBe(owner.cookie);
  expect((await request.post(`${api}/auth/logout`, { headers: { Cookie: cookie } })).status()).toBe(204);
  expect((await request.post(`${api}/auth/refresh`, { headers: { Cookie: cookie } })).status()).toBe(401);
});
