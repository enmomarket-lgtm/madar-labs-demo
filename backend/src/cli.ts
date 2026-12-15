/**
 * Jobs run by hand: `npm run migrate`, `npm run create-admin -- --username x --name "X Y"`, `npm run seed:demo`, `node dist/cli.js reindex`,
 * `node dist/cli.js reset-two-factor --username x` (a lost phone, when no other administrator can reset it).
 */
import { createInterface } from "node:readline/promises";
import { ROLES, TEMPORARY_MS } from "./auth";
import { loadConfig } from "./config";
import { reindexAll } from "./archive";
import { audit, createDb, migrate } from "./db";
import { seedDemo } from "./demo";
import { hashPassword, passwordProblem } from "./passwords";

const [command, ...rest] = process.argv.slice(2);
const option = (name: string) => { const i = rest.indexOf("--" + name); return i >= 0 ? rest[i + 1] : undefined; };
const has = (name: string) => rest.includes("--" + name);

const config = loadConfig();
const db = createDb(config.databaseUrl);

/** Asks for a secret without showing it, nor leaving it on the screen. From a pipe, reads one line. */
async function askHidden(question: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) { const rl = createInterface({ input: stdin }); const line = await rl.question(question); rl.close(); return line; }
  stdout.write(question);
  stdin.setRawMode(true); stdin.resume(); stdin.setEncoding("utf8");
  return new Promise((resolve, reject) => {
    let typed = "";
    const done = () => { stdin.off("data", key); stdin.setRawMode(false); stdin.pause(); stdout.write("\n"); };
    const key = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") { done(); resolve(typed); return; }
        if (ch === "\u0003") { done(); reject(new Error("Stopped.")); return; }
        typed = ch === "\u007f" || ch === "\b" ? typed.slice(0, -1) : typed + ch;
      }
    };
    stdin.on("data", key);
  });
}

async function main() {
  if (command === "migrate") {
    const applied = await migrate(db);
    console.log(applied.length ? `Applied: ${applied.join(", ")}` : "The database is up to date.");
  } else if (command === "create-admin") {
    await migrate(db);
    const username = (option("username") ?? "").toLowerCase(), name = option("name") ?? "", role = option("role") ?? "mgr";
    if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username) || !name.trim() || !ROLES.includes(role as never)) throw new Error(`Usage: create-admin --username <name> --name "<full name>" [--role ${ROLES.join("|")}]\nThe password is asked for, without showing it.`);
    // always typed here, never taken from the settings: ADMIN_PASSWORD may be an old first password others have seen
    if (!process.stdin.isTTY) throw new Error("create-admin asks for the password: run it in a terminal (docker compose exec -it …).");
    const password = await askHidden("Password: ");
    if ((await askHidden("The same password again: ")) !== password) throw new Error("The two passwords differ.");
    const problem = passwordProblem(password, [username, name]);
    if (problem) throw new Error(problem);
    await db.query("insert into users (username, name, role, admin, password_hash, must_change_password, password_until) values ($1, $2, $3, true, $4, true, $5)",
      [username, name.trim(), role, await hashPassword(password), new Date(Date.now() + TEMPORARY_MS)]);
    await audit(db, null, "account.bootstrap", username);
    console.log(`Administrator "${username}" created. The password works for three days and must be replaced at the first sign-in.`);
  } else if (command === "reset-two-factor") {
    // the way back when the only administrator lost their phone and their recovery codes: needs access to the server itself
    await migrate(db);
    const username = (option("username") ?? "").toLowerCase();
    const { rows: [u] } = await db.query("select id from users where username = $1", [username]);
    if (!u) throw new Error("Usage: reset-two-factor --username <name> (an existing account)");
    await db.tx(async (c) => {
      await c.query("update users set totp_key = null, totp_pending = null, totp_on_at = null, totp_step = null where id = $1", [u.id]);
      await c.query("delete from recovery_codes where user_id = $1", [u.id]);
      await c.query("delete from login_challenges where user_id = $1", [u.id]);
      await c.query("delete from sessions where user_id = $1", [u.id]);
      await c.query("delete from login_attempts where username = $1 and kind = 'code'", [username]);
      await audit(c, null, "account.twoFactorReset", username, { by: "server console" });
    });
    console.log(`Two-step sign-in of "${username}" was reset: they set up their app again at the next sign-in, if the rule asks it.`);
  } else if (command === "seed-demo") {
    await migrate(db);
    const { rows: [{ n }] } = await db.query<{ n: number }>("select (select count(*) from users)::int + (select count(*) from receipts)::int as n");
    if (n > 0 && !has("force")) throw new Error("This database already holds accounts or records. seed-demo erases ALL of it. Add --force only if that is what you want.");
    if (process.env.NODE_ENV === "production" && !has("force")) throw new Error("seed-demo is for trying the product, not for the live system.");
    const password = process.env.DEMO_PASSWORD ?? "";
    const problem = passwordProblem(password);
    if (problem) throw new Error(`Set DEMO_PASSWORD in backend/.env first. ${problem}`);
    const out = await seedDemo(db, { now: Date.now(), password });
    console.log(`Demo loaded: ${out.receipts} receipts. Accounts (password: the DEMO_PASSWORD of backend/.env): ${out.accounts.join(", ")}`);
  } else if (command === "reindex") {
    // the archive's search lines are written again from the records themselves: after a restore, or if a search looks wrong
    await migrate(db);
    console.log(`The archive index was rebuilt: ${await reindexAll(db)} lines.`);
  } else {
    throw new Error("Commands: migrate | create-admin | seed-demo | reindex | reset-two-factor");
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; }).finally(() => db.close());
