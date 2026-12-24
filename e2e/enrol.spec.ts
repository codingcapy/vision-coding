import { test, expect, type Page } from "@playwright/test";
import {
  createLoggedInUser,
  createUserViaApi,
  enrolViaApi,
  expectLoggedIn,
  logoutViaUi,
  seedEnrolments,
  uniqueUser,
} from "./helpers";

const COURSE = "python1";
const COURSE_TITLE = "Python I";
const OTHER_COURSE = "python2";

const courseUrl = (course: string) => `/courses/${course}`;

function enrolButton(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function trackEnrolmentPosts(page: Page) {
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/api/v0/enrolments")) {
      posts.push(r.url());
    }
  });
  return posts;
}

async function holdRequests(page: Page, url: string, method: string) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    if (route.request().method() !== method) return route.fallback();
    await gate;
    await route.continue();
  });
  return release;
}

async function openCourseViaMenu(page: Page, title: string) {
  await page.getByText("Programs", { exact: true }).click();
  await page.getByRole("link", { name: "All courses" }).click();
  await page.getByText(title, { exact: true }).click();
}

test("logged-out visitor clicking Enrol Now goes to login without calling the API", async ({
  page,
}) => {
  const posts = trackEnrolmentPosts(page);
  await page.goto(courseUrl(COURSE));

  await enrolButton(page, "Enrol Now").click();

  await expect(page).toHaveURL(/\/login$/);
  expect(posts).toHaveLength(0);
});

test("logged-out visitors are redirected away from the profile page", async ({
  page,
}) => {
  await page.goto("/profile");
  await expect(page).toHaveURL("/");
});

test("enrols, confirms, locks the button and lists the course on the profile", async ({
  page,
  context,
}) => {
  const user = await createLoggedInUser(context.request);
  await page.goto(courseUrl(COURSE));
  await expectLoggedIn(page, user);

  await enrolButton(page, "Enrol Now").click();

  await expect(
    page.getByText("You have successfully enrolled into this course!"),
  ).toBeVisible();
  await expect(enrolButton(page, "Enrolled")).toBeDisabled();

  await page.getByRole("link", { name: "profile", exact: true }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByText(COURSE_TITLE, { exact: true })).toBeVisible();
  await expect(page.getByText("Pending", { exact: true })).toBeVisible();
});

test("shows Enrolling... while in flight and ignores a second click", async ({
  page,
  context,
}) => {
  const posts = trackEnrolmentPosts(page);
  await createLoggedInUser(context.request);
  await page.goto(courseUrl(COURSE));
  await expect(enrolButton(page, "Enrol Now")).toBeEnabled();
  const release = await holdRequests(page, "**/api/v0/enrolments", "POST");

  await enrolButton(page, "Enrol Now").click();
  await expect(enrolButton(page, "Enrolling...")).toBeDisabled();
  await enrolButton(page, "Enrolling...").click({ force: true });
  release();

  await expect(enrolButton(page, "Enrolled")).toBeDisabled();
  expect(posts).toHaveLength(1);
});

test("the enrolled state survives a reload", async ({ page, context }) => {
  await createLoggedInUser(context.request);
  await enrolViaApi(context.request, COURSE);

  await page.goto(courseUrl(COURSE));
  await expect(enrolButton(page, "Enrolled")).toBeDisabled();
  await page.reload();

  await expect(enrolButton(page, "Enrolled")).toBeDisabled();
  await expect(page.getByText("to view your courses.")).toBeVisible();
});

test("enrolling in one course leaves other courses enrollable", async ({
  page,
  context,
}) => {
  await createLoggedInUser(context.request);
  await enrolViaApi(context.request, COURSE);

  await page.goto(courseUrl(OTHER_COURSE));

  await expect(enrolButton(page, "Enrol Now")).toBeEnabled();
});

test("a cancelled enrolment does not block enrolling again", async ({
  page,
  context,
}) => {
  const user = await createLoggedInUser(context.request);
  await seedEnrolments(user.email, COURSE, 1);

  await page.goto(courseUrl(COURSE));
  await enrolButton(page, "Enrol Now").click();
  await expect(enrolButton(page, "Enrolled")).toBeDisabled();

  await page.getByRole("link", { name: "profile", exact: true }).click();
  await expect(page.getByText(COURSE_TITLE, { exact: true })).toHaveCount(2);
  await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(page.getByText("Pending", { exact: true })).toBeVisible();
});

test("shows the server error when the course was enrolled elsewhere, then syncs to Enrolled", async ({
  page,
  context,
}) => {
  await createLoggedInUser(context.request);
  await page.goto(courseUrl(COURSE));
  await expect(enrolButton(page, "Enrol Now")).toBeEnabled();
  await enrolViaApi(context.request, COURSE);

  await enrolButton(page, "Enrol Now").click();

  await expect(page.getByRole("alert")).toHaveText("Already enrolled");
  await expect(enrolButton(page, "Enrolled")).toBeDisabled();
});

test("a second user in the same tab never sees the first user's enrolment", async ({
  page,
  context,
  request,
}) => {
  const a = await createLoggedInUser(context.request);
  await enrolViaApi(context.request, COURSE);
  const b = uniqueUser();
  await createUserViaApi(request, b);

  await page.goto(courseUrl(COURSE));
  await expectLoggedIn(page, a);
  await expect(enrolButton(page, "Enrolled")).toBeDisabled();
  await logoutViaUi(page, a);

  const release = await holdRequests(
    page,
    `**/api/v0/enrolments/${COURSE}`,
    "GET",
  );
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByPlaceholder("Email").fill(b.email);
  await page.getByPlaceholder("Password").fill(b.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expectLoggedIn(page, b);
  await openCourseViaMenu(page, COURSE_TITLE);

  await expect(enrolButton(page, "Loading...")).toBeVisible();
  await expect(enrolButton(page, "Enrolled")).toHaveCount(0);
  release();
  await expect(enrolButton(page, "Enrol Now")).toBeEnabled();
});

test("the profile stays on /profile after a reload and lists the enrolment", async ({
  page,
  context,
}) => {
  await createLoggedInUser(context.request);
  await enrolViaApi(context.request, COURSE);

  await page.goto("/profile");
  await expect(page.getByText(COURSE_TITLE, { exact: true })).toBeVisible();
  await page.reload();

  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByText(COURSE_TITLE, { exact: true })).toBeVisible();
});

test("the profile loads more enrolments as you scroll", async ({
  page,
  context,
}) => {
  const user = await createLoggedInUser(context.request);
  await seedEnrolments(user.email, COURSE, 12);

  await page.goto("/profile");
  const cards = page.getByText(COURSE_TITLE, { exact: true });
  await expect(cards).toHaveCount(10);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

  await expect(cards).toHaveCount(12);
});
