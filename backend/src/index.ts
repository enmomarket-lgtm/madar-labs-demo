/** Starts the server: brings the database up to date, then listens. */
import { buildApp } from "./app";
import { ensureIndex } from "./archive";
import { ensureFirstAdmin, sealTwoFactorKeys } from "./auth";
import { loadConfig } from "./config";
import { createDb, migrate, workingRole, type Db } from "./db";
import { seedDemoIfEmpty } from "./demo";
import { passwordProblem } from "./passwords";

const config = loadConfig();
// the owner of the schema: brings it up to date and prepares the first data, then hands over (below)
const owner = createDb(config.databaseUrl);
let db: Db = owner;

const applied = await migrate(db);
if (applied.length) console.log(`[db] applied ${applied.join(", ")}`);
// the authenticator keys are sealed with SECRET_KEY; without it they are kept readable, and the log says so
const sealed = await sealTwoFactorKeys(db, config.secret);
if (sealed) console.log(`[auth] ${sealed} authenticator keys sealed with SECRET_KEY`);
if (!config.secret) console.warn("[auth] SECRET_KEY is not set: authenticator keys are stored readable in the database (openssl rand -hex 32)");
console.log(`[auth] two-step sign-in required for: ${{ admins: "administrators", all: "everyone", none: "nobody (available to all)" }[config.twoFactor]}`);
// a trial installation: an empty database receives the demo's invented lab and its accounts. Never set on the lab's own system.
if (/^(1|true|yes|on)$/i.test(process.env.DEMO_ON_EMPTY ?? "")) {
  const password = process.env.DEMO_PASSWORD ?? "", problem = passwordProblem(password);
  if (problem) console.warn(`[demo] DEMO_ON_EMPTY is set but DEMO_PASSWORD cannot be used: ${problem}`);
  else {
    const loaded = await seedDemoIfEmpty(db, { now: Date.now(), password });
    if (loaded) console.log(`[demo] the database was empty: demo loaded, ${loaded.receipts} receipts, accounts ${loaded.accounts.join(", ")}`);
  }
}
const admin = await ensureFirstAdmin(db);
if (admin) console.log(`[accounts] first administrator "${admin}" created; the password must be replaced at the first sign-in`);
else if (!(await db.query("select 1 from users limit 1")).rows.length) console.warn("[accounts] no account yet: set ADMIN_USERNAME and ADMIN_PASSWORD, or run `npm run create-admin`");

const lines = await ensureIndex(db);
if (lines) console.log(`[archive] ${lines} records listed for the archive and the reports`);

// from here on the server works as a role that cannot change the schema nor erase the audit trail
const appPassword = process.env.APP_DB_PASSWORD ?? "";
if (appPassword.length >= 16) {
  db = createDb(await workingRole(owner, config.databaseUrl, appPassword));
  await db.query("select 1");
  await owner.close();
  console.log("[db] working as the restricted role madar_app: the audit trail can be added to and read, never changed");
} else console.warn("[db] APP_DB_PASSWORD is not set (16 characters or more): the server works as the database owner (openssl rand -hex 24)");

const { app, receipts, events, mailer, tidy } = await buildApp({ db, config });
// open screens are told about changes as they are saved; without this they still ask again by themselves
await events.start();

// decisions are passed on when their delay is over, whether or not anyone is looking at a screen
const release = setInterval(() => { receipts.releaseDue().catch((e: unknown) => app.log.error(e, "passing decisions on failed")); }, 1000);
const purge = setInterval(() => { tidy().catch((e: unknown) => app.log.error(e)); }, 36e5);
// alerts also leave by e-mail, a moment after they are raised; a mail server that is down is tried again later
const post = mailer ? setInterval(() => { mailer.sendDue().catch((e: unknown) => app.log.error(e, "sending e-mail failed")); }, 5000) : undefined;
if (mailer) mailer.verify().then(() => console.log(`[mail] alerts are also sent by e-mail, from ${config.mail?.from}`), (e: unknown) => console.warn(`[mail] the mail server cannot be reached yet: ${e instanceof Error ? e.message : String(e)}. Letters wait and are tried again.`));
else if (process.env.SMTP_URL || process.env.MAIL_FROM) console.warn("[mail] SMTP_URL and MAIL_FROM are both needed: no e-mail is sent");

async function stop() {
  clearInterval(release); clearInterval(purge); clearInterval(post);
  await app.close();
  await db.close();
  process.exit(0);
}
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());

await app.listen({ host: config.host, port: config.port });
