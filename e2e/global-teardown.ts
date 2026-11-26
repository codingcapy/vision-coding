import pg from "pg";

export default async function globalTeardown() {
  const client = new pg.Client({
    connectionString: process.env.E2E_CONNECTIONSTRING,
  });
  await client.connect();
  try {
    // refresh_tokens rows go with them (ON DELETE CASCADE)
    await client.query(
      "delete from users where email like 'e2e-%@example.test'",
    );
  } finally {
    await client.end();
  }
}
