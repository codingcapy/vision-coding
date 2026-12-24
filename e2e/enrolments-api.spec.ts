import {
  test,
  expect,
  type APIRequestContext,
  type APIResponse,
  type PlaywrightWorkerArgs,
} from "@playwright/test";
import {
  API,
  createLoggedInUser,
  createUserViaApi,
  enrolViaApi,
  loginViaApi,
  seedEnrolments,
  setUserRole,
  uniqueUser,
} from "./helpers";

const COURSE = "python1";

type PW = PlaywrightWorkerArgs["playwright"];

const sessions: APIRequestContext[] = [];
test.afterEach(async () => {
  await Promise.all(sessions.splice(0).map((s) => s.dispose()));
});

async function newSession(playwright: PW) {
  const request = await playwright.request.newContext();
  sessions.push(request);
  const user = await createLoggedInUser(request);
  return { request, user };
}

async function newAdminSession(playwright: PW) {
  const request = await playwright.request.newContext();
  sessions.push(request);
  const user = uniqueUser();
  await createUserViaApi(request, user);
  await setUserRole(user.email, "admin");
  await loginViaApi(request, user);
  return { request, user };
}

async function listEnrolments(
  request: APIRequestContext,
  limit: number,
  cursor?: number,
) {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor !== undefined) query.set("cursor", String(cursor));
  const res = await request.get(`${API}/enrolments?${query}`);
  expect(res.status()).toBe(200);
  return (await res.json()) as {
    enrolments: { enrolmentId: number }[];
    nextCursor: number | null;
  };
}

const update = (request: APIRequestContext, data: object) =>
  request.post(`${API}/enrolments/update`, { data });

test("every enrolment endpoint rejects anonymous callers with 401", async ({
  request,
}) => {
  const statuses = await Promise.all([
    request.get(`${API}/enrolments`),
    request.get(`${API}/enrolments/${COURSE}`),
    request.get(`${API}/enrolments/all`),
    request.post(`${API}/enrolments`, { data: { course: COURSE } }),
    update(request, { enrolmentId: 1, progress: 10 }),
  ]).then((responses: APIResponse[]) => responses.map((r) => r.status()));
  expect(statuses).toEqual([401, 401, 401, 401, 401]);
});

test("rejects an unknown course with 400", async ({ playwright }) => {
  const { request } = await newSession(playwright);

  const post = await request.post(`${API}/enrolments`, {
    data: { course: "cobol" },
  });
  const get = await request.get(`${API}/enrolments/cobol`);

  expect(post.status()).toBe(400);
  expect(get.status()).toBe(400);
});

test("enrolling twice in the same course is rejected with 409", async ({
  playwright,
}) => {
  const { request } = await newSession(playwright);
  await enrolViaApi(request, COURSE);

  const res = await request.post(`${API}/enrolments`, {
    data: { course: COURSE },
  });

  expect(res.status()).toBe(409);
  expect(await res.text()).toContain("Already enrolled");
});

test("two simultaneous enrolments create exactly one row", async ({
  playwright,
}) => {
  const { request } = await newSession(playwright);

  const responses = await Promise.all([
    request.post(`${API}/enrolments`, { data: { course: COURSE } }),
    request.post(`${API}/enrolments`, { data: { course: COURSE } }),
  ]);

  expect(responses.map((r) => r.status()).sort()).toEqual([200, 409]);
  expect((await listEnrolments(request, 10)).enrolments).toHaveLength(1);
});

test("users only see their own enrolments", async ({ playwright }) => {
  const a = await newSession(playwright);
  const b = await newSession(playwright);
  await enrolViaApi(a.request, COURSE);

  const single = await b.request.get(`${API}/enrolments/${COURSE}`);
  expect((await single.json()).enrolment).toBeUndefined();
  expect(await listEnrolments(b.request, 10)).toEqual({
    enrolments: [],
    nextCursor: null,
  });
});

test("lists enrolments newest first and pages by cursor", async ({
  playwright,
}) => {
  const { request, user } = await newSession(playwright);
  const ids = (await seedEnrolments(user.email, COURSE, 5)).sort(
    (x, y) => y - x,
  );

  const page1 = await listEnrolments(request, 2);
  expect(page1.enrolments.map((e) => e.enrolmentId)).toEqual(ids.slice(0, 2));
  expect(page1.nextCursor).toBe(ids[1]);

  const page2 = await listEnrolments(request, 2, page1.nextCursor!);
  expect(page2.enrolments.map((e) => e.enrolmentId)).toEqual(ids.slice(2, 4));
  expect(page2.nextCursor).toBe(ids[3]);

  const page3 = await listEnrolments(request, 2, page2.nextCursor!);
  expect(page3.enrolments.map((e) => e.enrolmentId)).toEqual(ids.slice(4));
  expect(page3.nextCursor).toBeNull();
});

test("non-admins get 403 from the admin endpoints", async ({ playwright }) => {
  const { request } = await newSession(playwright);

  expect((await request.get(`${API}/enrolments/all`)).status()).toBe(403);
  expect(
    (await update(request, { enrolmentId: 1, progress: 10 })).status(),
  ).toBe(403);
});

test("admins can list all enrolments and update one", async ({
  playwright,
  request: anonymous,
}) => {
  const target = uniqueUser();
  await createUserViaApi(anonymous, target);
  const [id] = await seedEnrolments(target.email, COURSE, 1, "pending");
  const { request } = await newAdminSession(playwright);

  const all = await request.get(`${API}/enrolments/all?limit=50`);
  expect(all.status()).toBe(200);
  const { enrolments } = await all.json();
  expect(enrolments.length).toBeGreaterThan(0);
  expect(enrolments[0]).toEqual(
    expect.objectContaining({
      username: expect.any(String),
      email: expect.any(String),
    }),
  );

  const res = await update(request, {
    enrolmentId: id,
    status: "active",
    progress: 40,
  });
  expect(res.status()).toBe(200);
  expect((await res.json()).enrolment).toEqual(
    expect.objectContaining({
      enrolmentId: id,
      status: "active",
      progress: 40,
    }),
  );
});

test("admin updates are validated", async ({ playwright }) => {
  const { request } = await newAdminSession(playwright);

  expect(
    (await update(request, { enrolmentId: 1, progress: 101 })).status(),
  ).toBe(400);
  expect((await update(request, { enrolmentId: 1 })).status()).toBe(400);
  expect(
    (
      await update(request, { enrolmentId: 2147483647, status: "active" })
    ).status(),
  ).toBe(404);
});

test("reactivating a cancelled enrolment while another is active is a 409", async ({
  playwright,
  request: anonymous,
}) => {
  const target = uniqueUser();
  await createUserViaApi(anonymous, target);
  await seedEnrolments(target.email, COURSE, 1, "active");
  const [cancelledId] = await seedEnrolments(target.email, COURSE, 1);
  const { request } = await newAdminSession(playwright);

  const res = await update(request, {
    enrolmentId: cancelledId,
    status: "pending",
  });

  expect(res.status()).toBe(409);
});
