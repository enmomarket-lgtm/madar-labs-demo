/** Alerts by e-mail: each alert of the bell is also sent to the people it is for, when they have an address and want it.
 *  A letter is written down in the same step as its alert (queueMail) and sent afterwards (sendDue), so a mail server
 *  that is slow or down never holds a save back, and a letter whose alert was withdrawn in the meantime is never sent. */
import nodemailer from "nodemailer";
import type { NoticeKind } from "../../src/domain/types";
import ar from "../../src/i18n/locales/ar.json";
import en from "../../src/i18n/locales/en.json";
import fr from "../../src/i18n/locales/fr.json";
import type { Config, MailConfig } from "./config";
import type { Db, Q, Row } from "./db";

export const LANGS = ["ar", "fr", "en"] as const;
export type Lang = (typeof LANGS)[number];
export const isLang = (x: unknown): x is Lang => LANGS.includes(x as Lang);

/** An address a letter can be sent to. Deliberately simple: the mail server has the last word. */
export const EMAIL = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\.]{2,}$/;

// the alerts are worded once, for the bell on the screens; a letter says the same sentence
const WORDS: Record<Lang, Record<string, string>> = { ar, fr, en };
/** The few sentences only a letter needs. */
const FRAME: Record<Lang, { open: string; why: string; reason: string; testSubject: string; testText: string }> = {
  en: {
    open: "Open the record",
    why: "You receive this e-mail because alerts by e-mail are on for your account in Madar Labs. You can switch them off in the menu under your name.",
    reason: "Reason",
    testSubject: "Madar Labs: test e-mail", testText: "This address will receive the alerts of Madar Labs.",
  },
  fr: {
    open: "Ouvrir la fiche",
    why: "Vous recevez ce message parce que les alertes par e-mail sont activées pour votre compte Madar Labs. Vous pouvez les désactiver dans le menu sous votre nom.",
    reason: "Motif",
    testSubject: "Madar Labs : e-mail d’essai", testText: "Cette adresse recevra les alertes de Madar Labs.",
  },
  ar: {
    open: "فتح السجل",
    why: "تصلك هذه الرسالة لأن التنبيهات بالبريد الإلكتروني مفعّلة لحسابك في Madar Labs. يمكنك إيقافها من القائمة تحت اسمك.",
    reason: "السبب",
    testSubject: "Madar Labs: رسالة تجريبية", testText: "سيستقبل هذا العنوان تنبيهات Madar Labs.",
  },
};

/** Minutes to wait after each failed try; after the last one the letter is given up. */
const RETRY_MINUTES = [1, 5, 15, 60, 180, 360, 720];
/** A letter being sent is held this long: if the server stops half-way, it is tried again afterwards. */
const HOLD = 10 * 60_000;
const KEEP_DAYS = 30;

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").trim();
const fill = (s: string, args: Record<string, string>) => s.replace(/\{\{(\w+)\}\}/g, (_, k: string) => args[k] ?? "");
/** A name or a value keeps its own reading direction inside a sentence of the other one: without this, an Arabic letter
 *  shows "Glycérine 99,5 %" as "% Glycérine 99,5". These two characters are invisible and are read by every mail program. */
const own = (s: string) => (s ? `\u2068${s}\u2069` : s);

/** The sentence of an alert, as the bell says it. `keep` wraps the test's name and the value, which may read the other way. */
export function alertLine(lang: Lang, n: { kind: NoticeKind; test: string; value: string }, keep: (s: string) => string = (s) => s): string {
  const key = n.kind === "informed" ? "alerts.informed." + n.value : n.kind === "fail" && n.test === "trials" ? "alerts.failTrials" : "alerts." + n.kind;
  return oneLine(fill(WORDS[lang][key] ?? WORDS.en[key] ?? n.kind, { test: keep(n.test), value: keep(n.value) }));
}

interface Letter { to: string; lang: Lang; subject: string; lines: string[]; link: { href: string; label: string } | null; note: string }

function page(l: Letter): { text: string; html: string } {
  const rtl = l.lang === "ar", side = rtl ? "right" : "left";
  const text = [...l.lines, ...(l.link ? ["", `${l.link.label}: ${l.link.href}`] : []), "", l.note].join("\n");
  const [head, ...rest] = l.lines;
  const html = `<!doctype html><html lang="${l.lang}" dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>`
    // fonts by name, never "the system's own": iPhone Safari drew empty boxes for Arabic with -apple-system in the trial
    + `<body style="margin:0;padding:24px 12px;background:#eef0f5;font-family:'Segoe UI',Roboto,'Helvetica Neue',Helvetica,Arial,sans-serif;color:#141821">`
    + `<table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td align="center">`
    + `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:520px;background:#ffffff;border-radius:14px"><tr><td dir="${rtl ? "rtl" : "ltr"}" style="padding:24px;text-align:${side}">`
    + `<p style="margin:0 0 6px;font-size:18px;line-height:1.35;font-weight:600">${esc(head)}</p>`
    + rest.map((x) => `<p style="margin:0 0 6px;font-size:15px;line-height:1.5;color:#3a4252">${esc(x)}</p>`).join("")
    + (l.link ? `<p style="margin:20px 0 0"><a href="${esc(l.link.href)}" style="display:inline-block;background:#2a4bc9;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:11px 20px;border-radius:999px">${esc(l.link.label)}</a></p>` : "")
    + `<p style="margin:24px 0 0;padding-top:14px;border-top:1px solid #e3e6ee;font-size:12px;line-height:1.5;color:#667085">${esc(l.note)}</p>`
    + `</td></tr></table></td></tr></table></body></html>`;
  return { text, html };
}

/** Writes down a letter for everyone an alert is for. Called in the same step as the alert itself. */
export async function queueMail(c: Q, mail: MailConfig | null, n: { id: string; kind: NoticeKind; rid: string; test: string; role: string | null; user: string | null }, now: number, by?: string) {
  if (!mail) return;
  await c.query(
    `insert into mail_outbox (notice_id, user_id, kind, receipt_id, test, created_at, send_after)
     select $1::uuid, u.id, $2, $3, $4, $5, $6 from users u
     where u.active and u.email is not null and u.email_alerts
       and (u.id = $7::uuid or u.role = $8)
       -- nobody is written to about their own step
       and u.id is distinct from $9::uuid
       -- a correction is only news to someone who was written to about the failure
       and ($2 <> 'corrected' or exists (select 1 from mail_outbox o where o.user_id = u.id and o.receipt_id = $3 and o.kind = 'fail' and o.test = $4 and o.sent_at is not null))`,
    [n.id, n.kind, n.rid, n.test, new Date(now), new Date(now + mail.delay), n.user, n.role, by ?? null]);
}

export interface Mailer {
  /** Sends the letters whose time has come. Safe to call often; a call that finds another one at work does nothing. */
  sendDue(limit?: number): Promise<{ sent: number; failed: number; dropped: number }>;
  /** One letter now, to see that the mail server takes it. Throws what the mail server answered. */
  sendTest(to: string, lang: Lang | null): Promise<void>;
  /** Whether the mail server can be reached with the settings given. */
  verify(): Promise<void>;
  /** Forgets letters that left, or were given up, long ago. */
  tidy(): Promise<void>;
  /** Waits for letters on their way, then lets the mail server go. */
  close(): Promise<void>;
}

/**
 * Letters carry names, records and links: they leave encrypted. smtps:// is encrypted from the start; smtp:// must switch
 * to TLS (STARTTLS) or nothing is sent, so that someone on the way cannot make the server talk in clear. Exceptions: a mail
 * server on this machine, and one whose address says ?requireTLS=false on purpose (a mail catcher on a test machine).
 */
export function encryption(url: string): { requireTLS?: boolean; tls: { minVersion: "TLSv1.2" } } {
  const u = new URL(url), host = u.hostname.replace(/^\[|\]$/g, "");
  const local = host === "localhost" || host === "::1" || /^127\./.test(host);
  const clear = u.protocol === "smtps:" || local || u.searchParams.get("requireTLS") === "false";
  return { ...(clear ? {} : { requireTLS: true }), tls: { minVersion: "TLSv1.2" } };
}

export function createMailer({ db, config }: { db: Db; config: Config }, log: { warn: (o: object, msg: string) => void }): Mailer | null {
  const mail = config.mail;
  if (!mail) return null;
  const transport = nodemailer.createTransport({ url: mail.url, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000, ...encryption(mail.url) });
  const send = (l: Letter) => transport.sendMail({
    from: mail.from, to: l.to, subject: oneLine(l.subject), ...page(l),
    // an automatic message: mail servers must not answer it with "out of office"
    headers: { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All" },
  });
  const langOf = (x: unknown): Lang => (isLang(x) ? x : mail.lang);

  function letter(row: Row): Letter {
    const lang = langOf(row.lang), notice = { kind: row.kind, test: row.test, value: row.value };
    return {
      to: row.email, lang,
      // a subject stays plain: mail programs lay it out themselves
      subject: `${row.receipt_id} · ${row.material}: ${alertLine(lang, notice)}`,
      // the reason of a concession or a rejection is only ever in Purchasing's alert: Purchasing tells the supplier
      lines: [own(row.material), alertLine(lang, notice, own), ...(row.why ? [`${FRAME[lang].reason}: ${own(row.why)}`] : []), own(row.receipt_id)],
      link: mail!.publicUrl ? { href: `${mail!.publicUrl}/raw/work/${encodeURIComponent(row.receipt_id)}`, label: FRAME[lang].open } : null,
      note: FRAME[lang].why,
    };
  }

  let busy = false, running: Promise<unknown> = Promise.resolve();
  async function sendNow(limit: number) {
    const out = { sent: 0, failed: 0, dropped: 0 };
    if (busy) return out;
    busy = true;
    try {
      const now = config.now();
      // alerts that were withdrawn, and readers who left, lost their address or switched this off: never sent
      out.dropped = (await db.query(
        `delete from mail_outbox o where o.sent_at is null and o.gave_up_at is null and o.send_after <= $1
           and (not exists (select 1 from notices n where n.id = o.notice_id)
             or not exists (select 1 from users u join notices n on n.id = o.notice_id
                            where u.id = o.user_id and u.active and u.email is not null and u.email_alerts
                              -- still the person the alert is for: someone moved to another role is not sent the lab's news
                              and (n.to_user = u.id or n.to_role = u.role)))`, [new Date(now)])).rowCount ?? 0;
      const { rows } = await db.query(
        `update mail_outbox o set send_after = $2
         from notices n, users u, receipts r
         where o.id in (select id from mail_outbox where sent_at is null and gave_up_at is null and send_after <= $1 order by send_after limit $3 for update skip locked)
           and n.id = o.notice_id and u.id = o.user_id and r.id = n.receipt_id and (n.to_user = u.id or n.to_role = u.role)
         returning o.id, o.attempts, u.email, u.lang, n.kind, n.receipt_id, n.test, n.value, n.why, r.name as material`, [new Date(now), new Date(now + HOLD), limit]);
      for (const row of rows) {
        try {
          await send(letter(row));
          await db.query("update mail_outbox set sent_at = $2, attempts = attempts + 1, last_error = null where id = $1", [row.id, new Date(config.now())]);
          out.sent += 1;
        } catch (e) {
          const tries = Number(row.attempts) + 1, wait = RETRY_MINUTES[tries - 1], why = oneLine(e instanceof Error ? e.message : String(e)).slice(0, 500);
          await db.query("update mail_outbox set attempts = $2, last_error = $3, send_after = $4, gave_up_at = $5 where id = $1",
            [row.id, tries, why, new Date(config.now() + (wait ?? 0) * 60_000), wait == null ? new Date(config.now()) : null]);
          out.failed += 1;
          log.warn({ receipt: row.receipt_id, tries, why }, wait == null ? "an alert could not be sent by e-mail and was given up" : "an alert could not be sent by e-mail yet; it will be tried again");
        }
      }
      return out;
    } finally { busy = false; }
  }

  return {
    sendDue(limit = 25) {
      // shutting down waits for this one: a letter handed to the mail server is then also marked as sent
      const job = sendNow(limit);
      running = job.catch(() => undefined);
      return job;
    },
    async sendTest(to, lang) {
      const l = langOf(lang);
      await send({ to, lang: l, subject: FRAME[l].testSubject, lines: [FRAME[l].testSubject, FRAME[l].testText], link: mail.publicUrl ? { href: mail.publicUrl, label: "Madar Labs" } : null, note: FRAME[l].why });
    },
    async verify() { await transport.verify(); },
    async tidy() { await db.query("delete from mail_outbox where coalesce(sent_at, gave_up_at) < $1", [new Date(config.now() - KEEP_DAYS * 864e5)]); },
    async close() { await running; transport.close(); },
  };
}
