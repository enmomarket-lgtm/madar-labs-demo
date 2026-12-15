/** The server put together: sign-in, the lab's addresses under /api, and the built screens for everything else. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import compress from "@fastify/compress";
import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { registerAccounts } from "./accounts";
import { registerAuth, type Deps } from "./auth";
import { HttpError } from "./errors";
import { createEvents, registerEvents } from "./events";
import { dropUnclaimedFiles, registerFiles } from "./files";
import { createMailer } from "./mail";
import { createReceipts } from "./receipts";
import { registerCatalogRoutes } from "./routes-catalog";
import { registerReceiptRoutes } from "./routes-receipts";

// Styles may be inline (the toasts write theirs); pictures may be data or blob addresses (a certificate's preview); nothing else from elsewhere.
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
  "connect-src 'self'", "object-src 'none'", "frame-src 'self' blob:", "worker-src 'self' blob:", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'",
].join("; ");

const UNIQUE: Record<string, string> = { users_username_key: "username_taken", users_name_key: "name_taken" };

export async function buildApp(deps: Deps) {
  const { db, config } = deps;
  const app = Fastify({
    logger: config.logger ? { level: "info", redact: ["req.headers.cookie", "req.headers.authorization"] } : false,
    trustProxy: config.trustProxy,
    bodyLimit: 1024 * 1024,
  });
  await app.register(cookie);
  // Answers travel compressed to every browser that accepts it (all do): the list of receipts is ten times smaller
  // on the wire, which is what a slow connection feels. Requests are never decompressed: the screens send none compressed.
  await app.register(compress, { globalDecompression: false, encodings: ["br", "gzip"], threshold: 1024 });

  app.addHook("onSend", async (req, reply) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("x-frame-options", "DENY");
    reply.header("referrer-policy", "same-origin");
    // the page runs only its own scripts and talks only to this server: an injected script could neither run nor send anything away.
    // A route that sets a stricter one (a stored file) keeps it.
    if (!reply.hasHeader("content-security-policy")) reply.header("content-security-policy", CSP);
    // no camera, microphone, location or payment for this site or anything it shows; its windows keep to themselves
    reply.header("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()");
    reply.header("cross-origin-opener-policy", "same-origin");
    reply.header("cross-origin-resource-policy", "same-origin");
    // once the product is reached over https, the browser never tries it over plain http again
    if (config.cookieSecure) reply.header("strict-transport-security", "max-age=15552000");
    // what the lab holds is never kept by a shared computer's browser or by a proxy on the way
    if (req.url.startsWith("/api/")) reply.header("cache-control", "no-store");
  });

  app.setErrorHandler((err: unknown, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: { code: err.code, message: err.message } });
    const e = err as { code?: string; constraint?: string; statusCode?: number; message?: string };
    // a name or a username that is already taken
    if (e.code === "23505") return reply.code(409).send({ error: { code: "conflict", message: UNIQUE[e.constraint ?? ""] ?? "conflict" } });
    // unreadable or oversized requests
    if (e.statusCode === 413 && req.url.startsWith("/api/files")) return reply.code(413).send({ error: { code: "invalid", message: "file_size" } });
    if (e.statusCode && e.statusCode >= 400 && e.statusCode < 500) return reply.code(e.statusCode).send({ error: { code: "invalid", message: e.message ?? "Bad request" } });
    req.log.error(err);
    return reply.code(500).send({ error: { code: "server", message: "Something went wrong on the server" } });
  });

  const auth = registerAuth(app, deps);
  const receipts = createReceipts(deps);
  // alerts also leave by e-mail when a mail server is set; without one, nothing changes
  const mailer = createMailer(deps, app.log);
  if (mailer) app.addHook("onClose", async () => { await mailer.close(); });
  registerAccounts(app, deps, mailer);
  registerCatalogRoutes(app, deps);
  registerReceiptRoutes(app, deps, receipts);
  registerFiles(app, deps);
  const events = createEvents(config.databaseUrl);
  registerEvents(app, deps, events, auth);
  app.addHook("onClose", async () => { await events.stop(); });

  app.get("/api/health", async () => { await db.query("select 1"); return { ok: true }; });

  // the built screens, when they are there: one address serves the whole product
  const web = existsSync(join(config.webRoot, "index.html"));
  if (web) {
    await app.register(fastifyStatic, {
      root: config.webRoot, cacheControl: false,
      // the build leaves a .br and a .gz beside each file worth it (backend/scripts/compress.mjs); they are sent as they are
      preCompressed: true,
      // file names under /assets carry a fingerprint of their content, so they can be kept for good; the page itself is always asked for again
      setHeaders: (res, path) => { res.header("cache-control", path.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache"); },
    });
  }
  app.setNotFoundHandler((req, reply) => {
    const page = web && req.method === "GET" && !req.url.startsWith("/api/") && !/\.[a-z0-9]+$/i.test(req.url.split("?")[0]);
    // every screen has its own address (/raw/work/R-0412), and all of them are the same page
    if (page) return reply.header("cache-control", "no-cache").sendFile("index.html");
    return reply.code(404).send({ error: { code: "not_found", message: "Not found" } });
  });

  // a Fastify instance can itself be awaited, so it travels inside an object
  return {
    app, receipts, events, mailer,
    /** Housekeeping, run now and then: sessions that ran out, files that no record took, and letters sent long ago. */
    async tidy() {
      await auth.purge(); await dropUnclaimedFiles(db, config.now()); await mailer?.tidy();
      // a form waits for its answer for seconds: after two days a key only takes room
      await db.query("delete from register_keys where created_at < $1", [new Date(config.now() - 2 * 864e5)]);
    },
  };
}

export type Built = Awaited<ReturnType<typeof buildApp>>;
