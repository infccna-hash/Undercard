// Probe the loopback tunnel: can any process on this machine log in as a
// privileged role without a password? Every answer must be a refusal.
import pg from "pg";

const users = ["supabase_admin", "postgres", "authenticator", "racks_minter"];
let leaked = false;
const run = async () => {
  for (const user of users) {
    const client = new pg.Client({ host: "127.0.0.1", port: 5445, user, database: "postgres" });
    let line;
    try {
      await client.connect();
      const r = await client.query("select current_user as u");
      line = `LOGGED IN as ${r.rows[0].u}`;
    } catch (e) {
      line = e.code ? `${e.code} ${e.message}` : e.message;
    } finally {
      await client.end().catch(() => {});
    }
    console.log(`${user.padEnd(16)} -> ${line}`);
    if (line.startsWith("LOGGED IN")) leaked = true;
  }
};
await run();
if (leaked) { console.error("✗ the tunnel lets a role in without a password"); process.exit(1); }
console.log("✓ every role was refused without a password");
