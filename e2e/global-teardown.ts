import pg from "pg";

export default async function globalTeardown() {
  const client = new pg.Client({
    connectionString: process.env.E2E_CONNECTIONSTRING,
  });
  await client.connect();
  try {
    // enrolments.user_id has no ON DELETE CASCADE, so delete them first.
    // refresh_tokens rows go with the users (ON DELETE CASCADE).
    await client.query(
      `delete from enrolments
       where user_id in (
         select user_id from users where email like 'e2e-%@example.test'
       )`,
    );
    await client.query(
      "delete from users where email like 'e2e-%@example.test'",
    );
  } finally {
    await client.end();
  }
}
