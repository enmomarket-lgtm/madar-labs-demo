/**
 * Telling the screens that something changed, the moment it is saved.
 * A change announces its kind inside its own transaction (`announce`); PostgreSQL passes that on when the transaction is kept,
 * to every server that listens, and each server tells the browsers it holds open. Only the kind travels ("receipts", "catalog"):
 * the browser then asks again and is answered with what that person may see.
 */
import type { ServerResponse } from "node:http";
import type { FastifyInstance, FastifyRequest } from "fastify";
import pg from "pg";
import { actor, type Deps } from "./auth";
import type { Q } from "./db";

const CHANNEL = "madar_changes";
export type Topic = "receipts" | "catalog";

/** Inside the transaction of the change: nothing is said if the change is not kept. */
export const announce = (c: Q, topic: Topic) => c.query("select pg_notify($1, $2)", [CHANNEL, topic]);

export function createEvents(databaseUrl: string) {
  const listeners = new Set<(topic: string) => void>();
  let client: pg.Client | null = null, stopped = false, timer: NodeJS.Timeout | undefined;
  const tell = (topic: string) => listeners.forEach((fn) => fn(topic));

  async function connect() {
    if (stopped) return;
    const c = new pg.Client({ connectionString: databaseUrl });
    let lost = false;
    const again = () => { if (lost || stopped) return; lost = true; client = null; c.end().catch(() => undefined); timer = setTimeout(() => void connect(), 5000); };
    c.on("notification", (m) => { if (m.channel === CHANNEL && m.payload) tell(m.payload); });
    c.on("error", again);
    c.on("end", again);
    try {
      await c.connect();
      await c.query(`listen ${CHANNEL}`);
      client = c;
      // whatever was announced while this server was not listening
      tell("all");
    } catch {
      again();
    }
  }

  return {
    /** Starts listening. Until it does, and on a database that does not allow it, the screens simply ask again by themselves. */
    start: () => connect(),
    async stop() { stopped = true; clearTimeout(timer); const c = client; client = null; await c?.end().catch(() => undefined); },
    on(fn: (topic: string) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    get listening() { return !!client; },
  };
}
export type Events = ReturnType<typeof createEvents>;

/** How long one stream lives. The browser opens the next by itself, and is asked who it is again. */
const STREAM_LIFE = 60 * 60_000;

/** Signs of life come every `config.liveBeat` (25 s). The screens allow a little more before they stop trusting a stream (src/api/live.ts). */
export function registerEvents(app: FastifyInstance, { config }: Deps, events: Events, session: { stillOpen(token: string | undefined): Promise<boolean>; tokenOf(req: FastifyRequest): string | undefined }) {
  const open = new Set<ServerResponse>();

  // never compressed: each line must leave at once
  app.get("/api/events", { compress: false }, (req, reply) => {
    actor(req);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", connection: "keep-alive",
      // a proxy in front must pass each line on at once
      "x-accel-buffering": "no", "x-content-type-options": "nosniff",
    });
    res.write("retry: 5000\n\n");
    open.add(res);
    const off = events.on((topic) => { res.write(`data: ${topic}\n\n`); });
    // A sign of life at once, then one now and then. The screen trusts the stream only while these arrive (a proxy
    // can let a stream open and then hold its lines back), and they keep the connection from being cut as idle.
    const alive = () => { res.write("event: beat\ndata: beat\n\n"); };
    alive();
    // a stream does not outlive its session: signed out, switched off or run out, the next sign of life is not sent
    const token = session.tokenOf(req);
    const beat = setInterval(() => { session.stillOpen(token).then((ok) => (ok ? alive() : res.end()), () => res.end()); }, config.liveBeat);
    const life = setTimeout(() => res.end(), STREAM_LIFE);
    res.on("close", () => { clearInterval(beat); clearTimeout(life); off(); open.delete(res); });
  });

  // a stream never ends by itself: on the way down they are ended, or the server would wait for them for ever
  app.addHook("preClose", async () => { open.forEach((res) => res.end()); });
}
