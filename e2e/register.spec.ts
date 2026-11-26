import { test, expect, type Page } from "@playwright/test";
import {
  createUserViaApi,
  expectLoggedIn,
  getAuthCookies,
  uniqueUser,
  type TestUser,
} from "./helpers";

async function submitSignup(page: Page, user: TestUser) {
  await page.goto("/signup");
  await page.getByPlaceholder("Username").fill(user.username);
  await page.getByPlaceholder("Email").fill(user.email);
  await page.getByPlaceholder("Password").fill(user.password);
  await page.getByRole("button", { name: "Register" }).click();
}

function trackUserPosts(page: Page) {
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/v0/users")) {
      posts.push(r.url());
    }
  });
  return posts;
}

test("registers, redirects home and stores tokens only in httpOnly cookies", async ({
  page,
  context,
}) => {
  const user = uniqueUser();
  await submitSignup(page, user);

  await expect(page).toHaveURL("/");
  await expectLoggedIn(page, user);

  const { access, refresh } = await getAuthCookies(context);
  expect(access?.httpOnly).toBe(true);
  expect(access?.sameSite).toBe("Lax");
  expect(refresh?.httpOnly).toBe(true);
  expect(refresh?.sameSite).toBe("Lax");
  expect(refresh?.path).toBe("/api/v0/user");

  expect(await page.evaluate(() => document.cookie)).not.toContain("token");
  expect(
    await page.evaluate(() => localStorage.getItem("jwt_access_token")),
  ).toBeNull();
});

test("shows an error when the email is already registered", async ({
  page,
  request,
  context,
}) => {
  const existing = uniqueUser();
  await createUserViaApi(request, existing);

  await submitSignup(page, { ...uniqueUser(), email: existing.email });

  await expect(
    page.getByText("An account with this email already exists"),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/signup$/);
  expect((await getAuthCookies(context)).access).toBeUndefined();
});

test("shows an error when the username is already taken", async ({
  page,
  request,
  context,
}) => {
  const existing = uniqueUser();
  await createUserViaApi(request, existing);

  await submitSignup(page, { ...uniqueUser(), username: existing.username });

  await expect(
    page.getByText("An account with this username already exists"),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/signup$/);
  expect((await getAuthCookies(context)).access).toBeUndefined();
});

test("rejects a password under 8 characters without calling the API", async ({
  page,
}) => {
  const posts = trackUserPosts(page);
  await submitSignup(page, { ...uniqueUser(), password: "short" });

  await expect(
    page.getByText("Password must be at least 8 characters"),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/signup$/);
  expect(posts).toHaveLength(0);
});

test("rejects a username over 32 characters without calling the API", async ({
  page,
}) => {
  const posts = trackUserPosts(page);
  await submitSignup(page, { ...uniqueUser(), username: "u".repeat(33) });

  await expect(
    page.getByText("Username too long! Max 32 characters"),
  ).toBeVisible();
  expect(posts).toHaveLength(0);
});
