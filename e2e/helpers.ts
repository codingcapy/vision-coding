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

export async function setUserStatus(email: string, status: string) {
  const client = new pg.Client({
    connectionString: process.env.E2E_CONNECTIONSTRING,
  });
  await client.connect();
  try {
    await client.query("update users set status = $1 where email = $2", [
      status,
      email,
    ]);
  } finally {
    await client.end();
  }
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
