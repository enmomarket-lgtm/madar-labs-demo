# Security review: 14 December 2026

The check covered the sign-in, two-step sign-in, and everything else that touches security:
- the server code, the screens and the database;
- the files people upload and download;
- e-mail, backups and restores;
- the Docker set-up and the install and update scripts.

There were three kinds of check:
- the code was read line by line;
- every fix got a test that fails without it;
- the running copy on this Mac (the "trial") was attacked from outside, the way someone on the internet would try.

No checker can honestly promise "100 %". What this review can say is which holes were found, that each one is closed and tested, and what is still open (at the end).

## What was found and fixed

### Serious

1. **There was no two-step sign-in at all.**
   - Built from scratch: a 6-digit code from a phone app (Google Authenticator, Microsoft Authenticator and the like).
   - Required for administrators by default (`TWO_FACTOR=admins`). It can be made required for everyone, or switched off.
   - Each person gets 10 one-time recovery codes for a lost phone. Another administrator, or the server console, can reset it.
   - See "Two-step sign-in" below.
2. **The server worked as the owner of the database.**
   - Anyone who took over the server program could rewrite or erase the audit trail.
   - It now works as a restricted role, `madar_app`. That role can add to the trail and read it, but never change or delete a line.
   - It cannot change tables, create roles or touch the record of updates.
   - Tested on the trial: delete, update and truncate on the trail were all refused.
3. **One person's name could be guessed from as many addresses as an attacker likes.** The limit counted per address only.
   - Now 20 wrong passwords on a name within 15 minutes locks the name for everyone except the person's own browser. A browser that has signed in before is recognised, so the real person is not locked out by an attacker.
   - Trial: refused at the 21st try, each try from a new address.
4. **The site was published on every network the server is on.**
   - It now listens on the machine itself only (`127.0.0.1`), and the tunnel brings visitors to it.
   - The install script refuses anything else unless `MADAR_LAN=1` is set on purpose.
   - Trial: refused from this Mac's own network address.
5. **Administrator powers worked from any open session.** These are creating accounts, resetting passwords, changing roles and resetting someone's two-step sign-in. A screen left open on a shared PC was enough.
   - These now ask for the password again, and the phone code, if not confirmed in the last 10 minutes.
6. **A session never ended while it was used.**
   - Now 7 days at most (`SESSION_MAX_DAYS`).
   - Changing the password gives a new session cookie, so an older stolen one stops working.
7. **Suppliers' certificates.**
   - Purchasing could download them, test results included; now refused.
   - A certificate now always downloads as a file, never opens inside the site. It is served in a sandbox, so a booby-trapped PDF cannot run scripts as the person who opens it.
   - File names are cleaned of hidden right-to-left characters, which can make a program's name read like a PDF's, and always end in `.pdf`.

### Medium

8. **Timing told which names exist.**
   - A name whose password had been stored at an older, cheaper setting answered a wrong password about 5 times faster than a name that does not exist. On the trial it was 100 ms against 350 ms.
   - A refusal is now never faster than a full check. Measured after the fix: the same time for both.
9. **IPv6:** one computer can have billions of addresses. Limits now count the whole /64 network as one place.
10. **Passwords:**
    - at least 12 characters;
    - words everyone tries first (in English, French and Arabic transliteration), runs like `123456789012`, and the person's own name or username are refused;
    - stored with scrypt at the cost OWASP recommends;
    - older, cheaper hashes are made again at the next sign-in.
11. **Temporary passwords never expired.** A password an administrator gives now works 3 days, and then a new one must be asked for. The same goes for the first administrator's password from the settings or the console.
12. **The console's `create-admin` could take the password from the environment,** where it shows in the process list and shell history. It now always asks on the keyboard.
13. **An administrator could change their own role** and leave the lab with no administrator. Refused; another administrator must do it.
14. **Undo:** anyone with the same role could undo someone else's step. Now only the person who did it can.
15. **A corrected test failure quietly became a pass.** It now waits for the lab manager's confirmation, and the manager sees what changed, from what, and by whom.
16. **Formula files:**
    - shares could be any number; they must now be 0–100;
    - a save without a version could overwrite a colleague's newer save; the version is now required;
    - dates came from the browser; they are now set by the server.
17. **E-mail could go out unencrypted.** TLS 1.2 or newer is now required, except to a mail catcher on the same machine.
18. **A restore that failed halfway left a half-empty database.**
    - It is now one transaction: all or nothing.
    - Trial: a failure forced at the end left all 58 deliveries in place.
    - A cut backup file is refused before anything is touched.
19. **Backups were readable by other users of the server.** Now only the owner can read them (`0600`, folder `0700`).
20. **The settings file (`.env`):**
    - the database role's password and the key that seals the phone-app keys are now made by the install script;
    - they are never replaced once made;
    - the file is readable by its owner only.
21. **The Docker image could have included `.env` files and keys.** They are now excluded.
22. **Updates did not fetch the security fixes of the base images.** They now do (`pull`, `build --pull`), after a backup.
23. **`ship.sh` could put code on the server that is not on GitHub.** Refused, unless `ALLOW_UNPUSHED=1`.
24. **Demo accounts with a known password could be created on a real server.**
    - Now refused unless `MADAR_TRIAL=1`.
    - The example settings no longer carry any password.

### Low

25. Browser protections added: `Permissions-Policy` (no camera, microphone, location, payment or USB), `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy`.
26. The sandbox rule of file downloads was overwritten by the site's general rule. It is now kept.
27. Two uploads at the same moment could take the same number. They now wait for each other.
28. A screen left open while the two-step rule changed showed errors. It now brings up the page that asks for the code.
29. In the new two-step code itself: three codes sent at the very same moment could each be checked before any was counted. A try is now taken before its code is checked.

## Two-step sign-in: how it works

- **After the right password:**
  - the browser gets only a ticket that lasts 5 minutes and allows 3 codes;
  - nothing of the lab opens before the code;
  - a code works once, and the same code cannot be used twice;
  - 5 wrong codes in a day stop code sign-ins for that person.
- **Setting the app up:**
  - the phone scans a QR code, or the person types the key shown under it, or taps "open in the app" on the phone itself;
  - the QR code is drawn on the page, by a small library with no dependencies of its own (`uqr`), so the key is never sent anywhere to have a picture made of it;
  - checked with the Mac's own QR reader: it reads the code, in the light and dark themes, as exactly the key printed under it.
- **The phone-app key:**
  - it is sealed in the database with AES-256-GCM under `SECRET_KEY`, so a copy of the database alone does not give the keys;
  - without `SECRET_KEY` the server warns at every start.
- **Recovery codes:**
  - they are stored only as hashes;
  - each works once;
  - new ones replace the old ones, and that needs the password and a code.
- **A lost phone:**
  - use a recovery code;
  - or ask another administrator ("Reset two-step sign-in" on the accounts page);
  - or, for the last administrator, the console: `node dist/cli.js reset-two-factor --username <name>`. Every reset is written in the audit trail.

## Checked and found sound

- **Forged requests from another site:** every change needs a header that a page of another site cannot add. Form posts are refused (403). No other site is allowed to read answers (CORS).
- **Same answer, same time:** a wrong name and a wrong password get the same answer, in the same time (after fix 8).
- **Bad input is refused before any slow work:**
  - a list or object instead of text: 400;
  - a 10 kB password: 400, in 6 ms;
  - a 3 MB request: 413.
- **Paths:** `/../etc/passwd`, `/.env`, `/.git/HEAD` and `/server/.env` (the server's folder was named `server` then; it is `backend` now, and only its `public` folder is ever served) give nothing away.
- **Database:** every query is parameterised (no SQL injection).
- **Cookies:**
  - `HttpOnly`, `Secure` and `SameSite`;
  - the session cookie has the `__Host-` prefix;
  - after logout the old cookie is refused.
- **Secrets:** none were found in the git history.
- **Libraries:** no known vulnerabilities in the server or the screens (`npm audit`, both 0). The test tool `vitest`, used only on the developer's machine, had a critical advisory; it was updated to 4.1.12, which fixes it, and the one low advisory in the screens was fixed too.

## Tests run

| What | Result |
|---|---|
| Server tests (15 files; 27 new: two-step sign-in 18, data integrity 6, database role 3) | 141 passed |
| Screen tests (14 files) | 152 passed |
| Demo browser tests | 196 passed |
| Live browser tests: sign-in with the phone-app code, delivery with certificate, live updates, archive and Excel, printing, standards import, Purchasing | 7 passed, on the local server and on the trial |
| Attacks from outside against the trial | listed above |

## Still open

1. **Render.** Render's database has one user, so the audit-trail protection by role is not there. Hostinger is the target, so this only matters if Render is ever used.
2. **The server machine.** At Hostinger: SSH with keys only, a firewall, automatic security updates, and Cloudflare Access in front of the site. All four are written step by step in [DEPLOY.md](DEPLOY.md). Accounts and keys there are yours to make.
3. **`SECRET_KEY` must be kept apart from the database backups.**
   - If it is lost, everyone sets up their phone app again.
   - If it leaks with a backup, the phone-app keys can be read.
4. **Limits live inside one server program.** That is right for one server. If the lab ever runs several, they must move into the database.
5. **What two-step codes cannot stop.**
   - A fake copy of the site can ask for a password and a code and use them at once (real-time phishing). Only passkeys stop that, and they would be a later step.
   - A person who shares their password and phone.
   - A server machine taken over at the system level.

## For the lab

Add one question to the seven kept for the lab: should every account use two-step sign-in (`TWO_FACTOR=all`), or only administrators, as now?
