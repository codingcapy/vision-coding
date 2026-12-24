import {
  expect,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { randomBytes } from "crypto";
import pg from "pg";

export const API = "http://localhost:3333/api/v0";
export const PASSWORD = "e2e-Password-123";

export type TestUser = { username: string; email: string; password: string };

// Email must keep the `e2e-...@example.test` shape: global-teardown deletes by it.
// Username must stay <= 32 chars.
export function uniqueUser(): TestUser {
  const id = `${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
  return {
    username: `e2e${id}`,
    email: `e2e-${id}@example.test`,
    password: PASSWORD,
  };
}

export async function createUserViaApi(
  request: APIRequestContext,
  user: TestUser,
) {
  const res = await request.post(`${API}/users`, { data: user });
  expect(res.status()).toBe(200);
}

async function withDb<T>(fn: (client: pg.Client) => Promise<T>) {
  const client = new pg.Client({
    connectionString: process.env.E2E_CONNECTIONSTRING,
  });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function setUserStatus(email: string, status: string) {
  await withDb((client) =>
    client.query("update users set status = $1 where email = $2", [
      status,
      email,
    ]),
  );
}

// Call before logging in: the role is baked into the JWT at login.
export async function setUserRole(email: string, role: string) {
  await withDb((client) =>
    client.query("update users set role = $1 where email = $2", [role, email]),
  );
}

// Assumes the users PK column is `user_id`. Returns the new enrolment ids.
export async function seedEnrolments(
  email: string,
  course: string,
  count: number,
  status: "pending" | "active" | "completed" | "cancelled" = "cancelled",
) {
  return withDb(async (client) => {
    const res = await client.query<{ enrolment_id: number }>(
      `insert into enrolments (user_id, course, status)
       select u.user_id, $2::course, $3::status
       from users u cross join generate_series(1, $4::int)
       where u.email = $1
       returning enrolment_id`,
      [email, course, status, count],
    );
    return res.rows.map((row: { enrolment_id: number }) => row.enrolment_id);
  });
}

export async function loginViaApi(
  request: APIRequestContext,
  creds: { email: string; password: string },
) {
  const res = await request.post(`${API}/user/login`, { data: creds });
  expect(res.status()).toBe(200);
  expect((await res.json()).result.user).not.toBeNull();
}

// Pass `context.request` so the browser context shares the session cookies.
export async function createLoggedInUser(request: APIRequestContext) {
  const user = uniqueUser();
  await createUserViaApi(request, user);
  await loginViaApi(request, user);
  return user;
}

export async function enrolViaApi(request: APIRequestContext, course: string) {
  const res = await request.post(`${API}/enrolments`, { data: { course } });
  expect(res.status()).toBe(200);
  return (await res.json()).enrolment as {
    enrolmentId: number;
    status: string;
  };
}

export async function loginViaUi(
  page: Page,
  creds: { email: string; password: string },
) {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(creds.email);
  await page.getByPlaceholder("Password").fill(creds.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

// Call on a page that shows the header with the username (not with the user menu already open).
export async function logoutViaUi(page: Page, user: TestUser) {
  await page.getByText(user.username, { exact: true }).click();
  await page.getByText("Log out", { exact: true }).click();
  await expectLoggedOut(page);
}

export async function getAuthCookies(context: BrowserContext) {
  const cookies = await context.cookies();
  return {
    access: cookies.find((c) => c.name === "access_token"),
    refresh: cookies.find((c) => c.name === "refresh_token"),
  };
}

// Call on a page that shows the header (e.g. "/").
export async function expectLoggedIn(page: Page, user: TestUser) {
  await expect(page.getByText(user.username, { exact: true })).toBeVisible();
}

export async function expectLoggedOut(page: Page) {
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
}
