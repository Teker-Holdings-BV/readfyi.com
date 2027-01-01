---
phase: quick-270101-oyb
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - packages/api/src/assets/email-templates/verification-reminder.html
  - packages/api/src/subscribers/confirmation-emails.ts
  - packages/api/src/subscribers/confirmation-emails.spec.ts
  - packages/api/src/subscribers/subscribers.controller.ts
  - packages/api/src/subscribers/subscribers.subscriber.ts
  - packages/api/src/common/schedule.ts
  - packages/api/src/email/bulk-send.ts
  - packages/api/src/newsletters/newsletter-sender.service.ts
  - packages/api/src/subscribers/subscribers.service.ts
  - packages/api/src/subscribers/subscribers.service.spec.ts
  - packages/api/src/subscribers/verification-reminder.service.ts
  - packages/api/src/subscribers/verification-reminder.service.spec.ts
  - packages/api/src/subscribers/subscribers.module.ts
  - FLOW.md
autonomous: true
requirements: [QUICK-270101-oyb]

must_haves:
  truths:
    - "A cron named verification-reminder is registered by the real SubscribersModule and runs daily at 08:00 UTC"
    - "It emails exactly the subscribers with verifiedAt null, not soft-deleted, with at least one subscription that is not soft-deleted, and createdAt > 08:00 UTC - 48h and <= 08:00 UTC - 24h of that UTC day, whatever the actual run time"
    - "Each of them gets one email, however many newsletters they subscribed to, with the subject 'Reminder: confirm your FYI subscription' and the opening text locked in CONTEXT.md; the rest of the HTML is the same as confirm-signup.html"
    - "The reminder and the signup confirmation email (both call sites) have a plain-text version; the signup email's HTML and subject are unchanged; neither has extra headers"
    - "A failed send is logged and the run continues without retry; AccountSuspendedException or SendingPausedException stops the run; an overlapping run is skipped; in production without WWW_HOST nothing is sent"
    - "There is no migration, no new column, no saved sent date, no manual command, script or endpoint, and no startup catch-up for this job"
  artifacts:
    - path: "packages/api/src/subscribers/confirmation-emails.ts"
      provides: "buildConfirmSignupEmail and buildVerificationReminderEmail (HTML + plain text)"
    - path: "packages/api/src/assets/email-templates/verification-reminder.html"
      provides: "Reminder HTML; copied to dist by the nest-cli.json assets glob"
    - path: "packages/api/src/subscribers/verification-reminder.service.ts"
      provides: "VerificationReminderService.sendReminders (@Cron) and reminderWindow(now)"
    - path: "packages/api/src/email/bulk-send.ts"
      provides: "ACCOUNT_LEVEL_ERRORS, sleep and sendRatePerSecond, shared with the newsletter sender"
  key_links:
    - from: "packages/api/src/subscribers/subscribers.module.ts"
      to: "VerificationReminderService"
      via: "providers array; SubscribersModule already imports EmailModule, so no module import is added"
      pattern: "VerificationReminderService"
    - from: "packages/api/src/subscribers/verification-reminder.service.ts"
      to: "SubscribersService.findUnverifiedCreatedBetween"
      via: "constructor injection, called with reminderWindow(new Date())"
      pattern: "findUnverifiedCreatedBetween"
    - from: "packages/api/src/subscribers/subscribers.controller.ts and subscribers.subscriber.ts"
      to: "buildConfirmSignupEmail"
      via: "emailService.send(buildConfirmSignupEmail(subscriber, wwwHost))"
      pattern: "buildConfirmSignupEmail"
---

<objective>
Add a daily `verification-reminder` cron at 08:00 UTC to packages/api. It emails people who signed up 24-48 hours earlier and have not confirmed their address. Also give the existing signup confirmation email a plain-text version.

Purpose: people who missed or ignored the confirmation email get one more chance to confirm.

Output: a shared builder for both emails, a reminder template, the cron service with its query and tests, and updated docs. Three atomic commits on the current branch `feature/24h-verification-reminder` (no push, no PR).
</objective>

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@.planning/quick/270101-oyb-add-verification-reminder-cron-at-08-00-/270101-oyb-CONTEXT.md
@packages/api/src/newsletters/newsletter-sender.service.ts
@packages/api/src/common/schedule.ts
@packages/api/src/subscribers/subscribers.controller.ts
@packages/api/src/subscribers/subscribers.subscriber.ts
@packages/api/src/subscribers/subscribers.service.ts
@packages/api/src/subscribers/subscribers.module.ts
@packages/api/src/assets/email-templates/confirm-signup.html

Facts checked during planning:

- **Commands** run from `/Users/halil.teker/Git/personal/readfyi.com/packages/api`. Jest's rootDir is `src`; specs sit next to their source.
- **Baseline test failure:** one test already fails at HEAD: `NewsletterSenderService › sends the rendered issue followed by the unsubscribe footer` (the spec does not know the "PS: How would you rate this issue" line). It is unrelated. Do not fix it; mention it in the SUMMARY. The full-suite command in this plan skips only that test; everything else passes at HEAD.
- **Baseline lint errors:** ESLint reports errors in files this plan does not touch. Lint only the touched files, and never run `npm run lint`: it has `--fix` and would rewrite unrelated files. All existing `.ts` files in `files_modified` are lint-clean now.
- **Module graph:** SubscriptionsModule imports SubscribersModule, so SubscribersModule must not import SubscriptionsModule. That is why the query and the cron service live in `src/subscribers`, queried from the subscriber side. SubscribersModule already imports EmailModule, so wiring needs only a new provider. `app.module.ts` does not change.
- **TypeORM:** without `withDeleted()`, the query builder adds `"deletedAt" IS NULL` for the main alias and inside the join condition of `innerJoin`. `getMany()` merges joined duplicates into one entity per primary key (`getRawMany()` would not).
- **Cron handlers** are called with the cron library's arguments, so the `@Cron` method must take no parameters. @nestjs/schedule catches and logs a rejected handler.
- **Assets:** nest-cli.json copies `assets/**/*` to dist, so the new template needs no config change. `__dirname + '../assets/...'` from `src/subscribers` resolves in both src and dist.
- **SES:** SesMailProvider already sends `plainTextContent` as UTF-8 text, and already logs the details of each failed send.
- **Testing without a database** (prototyped, works): `new DataSource({ type: 'postgres', entities: [SubscribersEntity, SubscriptionsEntity] })`, then `buildMetadatas()` (protected, so cast), gives working repositories and query builders without connecting.

Rules:
- Never read or print any `.env*` file (reads are denied). Never boot the API or AppModule, never connect to a database, never send a real email. The local env may be production-like.
- `TODOs.md` and `.planning/STATE.md` have uncommitted edits that are not yours. Stage files by explicit path only (no `git add -A`, `git add .` or `git commit -a`).
- Scope searches to `packages/api`: `reports/` holds subscriber data.
</context>

<coverage_audit>
| Source item (CONTEXT.md) | Covered by |
|---|---|
| Schedule: 08:00 UTC, cron name, constant in schedule.ts, window from the fixed 08:00 | Task 2 |
| Recipients: unverified, in window, not deleted, active subscription, one email each | Task 2 |
| Duplicates and missed runs: no column, migration, manual command, endpoint or catch-up | Task 2 (nothing built), Task 3 (documented) |
| Send failures: log, continue, no retry, stop on account-level errors | Task 2 |
| Email: subject, opening text, rest as confirm-signup.html, no List-Unsubscribe | Task 1 |
| Email: plain text for the reminder and the signup email; signup HTML and subject unchanged | Task 1 |
| Discretion: half-open window; overlap guard, send rate and WWW_HOST abort; minimal newsletter sender change | Task 2 |
| Discretion: one shared helper for both emails and both signup call sites | Task 1 |
| Docs: FLOW.md; schedule.ts header | Task 3; Task 2 |
| Constraint: template reaches dist; no circular import | Task 3 (build check); Task 2 (wiring test) |
</coverage_audit>

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Build the signup and reminder emails in one helper, both with plain text</name>
  <files>packages/api/src/assets/email-templates/verification-reminder.html, packages/api/src/subscribers/confirmation-emails.ts, packages/api/src/subscribers/confirmation-emails.spec.ts, packages/api/src/subscribers/subscribers.controller.ts, packages/api/src/subscribers/subscribers.subscriber.ts</files>
  <behavior>
    confirmation-emails.spec.ts, for a subscriber `uuid-1` / `one@example.com` and host `https://readfyi.com`:
    - Signup email: subject is `Confirm your FYI subscription (5 seconds)`; htmlBody equals the confirm-signup.html file with the two link placeholders replaced; one `to` recipient with an empty name; `headers` is undefined.
    - Reminder email: subject is `Reminder: confirm your FYI subscription`; htmlBody contains `Just a reminder: your FYI subscription isn't confirmed yet.` and `👉 Click the button below to confirm it.`; `headers` is undefined.
    - Reminder template drift guard: confirm-signup.html with exactly three strings replaced (title, first opening line, second opening line) equals verification-reminder.html.
    - Both emails: no `{{` left in html or text; html and text contain `https://readfyi.com/subscribers/verify?token=uuid-1` and `https://readfyi.com/manage-subscriptions?token=uuid-1`; the full plain text equals the expected string.
    - Call sites: `SubscribersSubscriber.afterInsert` and `SubscribersController.sendVerificationEmail`, built with mocks, each call `emailService.send` once with exactly what `buildConfirmSignupEmail` returns. Restore `process.env.WWW_HOST` after the afterInsert test.
  </behavior>
  <action>
    Create verification-reminder.html as a copy of confirm-signup.html with only these changes, per the Email decision: the title becomes the reminder subject, the "One last step..." line becomes "Just a reminder: your FYI subscription isn't confirmed yet.", and the "👉 Click the button below to confirm your subscription." line becomes "👉 Click the button below to confirm it.". Use a straight apostrophe and keep each sentence on one line. Do not touch confirm-signup.html.

    Create confirmation-emails.ts, a plain module without Nest decorators. Read both templates once at load, the way the controller does now. Export `buildConfirmSignupEmail(subscriber, wwwHost)` and `buildVerificationReminderEmail(subscriber, wwwHost)`: `subscriber` is the `uuid` and `email` of SubscriberProps, `wwwHost` is `string | undefined`, and both return SendEmailParams. Import SendEmailParams with `import type`, so the compiled file has no `src/...` import and Task 3 can load it on its own. Both functions share one internal function that builds the two links, fills the template and assembles the text, so the emails differ only in template, subject and opening lines. Set only `to`, `subject`, `htmlBody` and `plainTextContent`.

    Plain text, with a blank line between blocks and a trailing newline: "Hi,"; the first opening line; the second opening line with the confirm link on the next line; the 📩 paragraph as one line without markup, keeping the curly quotes around YES; "Best,"; "FYI Newsletter"; then "Didn't signup? Please manage your subscriptions or unsubscribe: " followed by the manage link. The opening lines are the same as in that email's HTML, except that the second line says "link" instead of "button", because plain text has no button.

    Use buildConfirmSignupEmail in both signup call sites and remove their template loading, link building and unused fs/path imports. Keep where each one gets WWW_HOST (process.env in the subscriber, ConfigService in the controller), the log lines, and everything else.

    Commit: `feat(api): add plain text to the confirmation email and build it in one place`.
  </action>
  <verify>
    <automated>cd /Users/halil.teker/Git/personal/readfyi.com/packages/api && npx jest subscribers/confirmation-emails && npx tsc --noEmit -p tsconfig.json && npx eslint src/subscribers/confirmation-emails.ts src/subscribers/confirmation-emails.spec.ts src/subscribers/subscribers.controller.ts src/subscribers/subscribers.subscriber.ts && git diff --exit-code 2dee7f2 -- src/assets/email-templates/confirm-signup.html</automated>
  </verify>
  <done>Both signup call sites send the same HTML and subject as before plus a plain-text version, and the reminder email can be built from the same helper with the locked subject and text.</done>
</task>

<task type="auto" tdd="true">
  <name>Task 2: Add the verification-reminder cron</name>
  <files>packages/api/src/common/schedule.ts, packages/api/src/email/bulk-send.ts, packages/api/src/newsletters/newsletter-sender.service.ts, packages/api/src/subscribers/subscribers.service.ts, packages/api/src/subscribers/subscribers.service.spec.ts, packages/api/src/subscribers/verification-reminder.service.ts, packages/api/src/subscribers/verification-reminder.service.spec.ts, packages/api/src/subscribers/subscribers.module.ts</files>
  <behavior>
    subscribers.service.spec.ts (unconnected DataSource from the context facts, with `createQueryRunner` stubbed to an object with `query`, `release` and `broadcaster.broadcast`; `query` records its arguments and returns rows with the columns `subscriber_uuid` and `subscriber_email`, wrapped as `{ records, raw }` when its third argument is true):
    - The SQL inner-joins subscriptions and contains `"subscription"."deletedAt" IS NULL`, `"subscriber"."deletedAt" IS NULL`, `"subscriber"."verifiedAt" IS NULL`, `"subscriber"."createdAt" > $1` and `"subscriber"."createdAt" <= $2`, with the two dates as parameters in that order.
    - Two rows for `uuid-1` (two newsletters) and one for `uuid-2` give two recipients of the shape `{ uuid, email }`.

    verification-reminder.service.spec.ts (same style as newsletter-sender.service.spec.ts: mocks, silenced Logger, NODE_ENV production and restored after, NEWSLETTER_SEND_RATE 1000):
    - Cron metadata: cronTime `0 8 * * *`, timeZone `UTC`, name `verification-reminder`.
    - Window: for 2027-01-03, runs at 08:00:00.200Z and at 14:37Z both query `2027-01-01T08:00:00.000Z` to `2027-01-02T08:00:00.000Z`; the next day's start equals this day's end.
    - Every recipient gets one email equal to `buildVerificationReminderEmail(recipient, WWW_HOST)`, with a single `to`; the summary has the right counts.
    - No recipients: nothing is sent and the summary is all zeros.
    - A MessageRejected failure for the first recipient: the next one is still sent, the failed one is not retried, `failed` is 1.
    - SendingPausedException and AccountSuspendedException (it.each): one send attempt, `stopped` is true.
    - Production without WWW_HOST: returns null, logs an error, does not query or send.
    - A second call while the first is in progress returns null; a later run works again, also after a run whose query rejected.
    - Wiring: a Nest testing module with `ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true })`, `ScheduleModule.forRoot()`, a small @Global module that provides and exports the unconnected DataSource, and the real SubscribersModule, with MailProvider overridden by a mock. After `init()`, `SchedulerRegistry.getCronJob('verification-reminder')` exists with cronTime source `0 8 * * *`. Always `close()` it. Never fire the job here.
  </behavior>
  <action>
    schedule.ts: add `VERIFICATION_REMINDER_CRON` (`0 8 * * *`) above PREPARE_CRON with a one-line comment. Update the header: it describes the daily jobs, of which there are now three; list the reminder first (emails people who signed up 24-48h earlier and did not confirm, VerificationReminderService); a restart across 08:00 also skips that run, and a missed reminder is never made up. Make the dailyCronTime comment refer to the crons above instead of naming two.

    bulk-send.ts: move ACCOUNT_LEVEL_ERRORS, sleep and the send-rate logic out of the newsletter sender, the last as `sendRatePerSecond(config: ConfigService): number` (same NEWSLETTER_SEND_RATE parsing, default 14). The newsletter sender imports them and drops its own copies. Change nothing else there.

    SubscribersService: add `findUnverifiedCreatedBetween(createdAfter: Date, createdUntil: Date)`, which returns `{ uuid, email }[]`. Use a query builder on `subscriber` with an inner join on `subscriber.subscriptions`, selecting only the uuid and email, with the conditions from the behavior block, ordered by createdAt ascending, and getMany. Write the subscriber deletedAt condition explicitly, like findActiveRecipients does. The doc comment says that the join skips people who removed all newsletters and that getMany returns each person once.

    verification-reminder.service.ts: export `reminderWindow(now: Date)`, which returns `{ createdAfter, createdUntil }`: 48h and 24h before 08:00 UTC of the UTC day of `now`, with the time taken from `dailyCronTime(VERIFICATION_REMINDER_CRON)`. Comment why it ignores the actual run time: consecutive days then neither overlap nor leave a gap, which is what prevents a second reminder, since nothing is saved.

    In the same file, add the injectable VerificationReminderService (ConfigService, SubscribersService, EmailService) with the parameterless `sendReminders()`, decorated with the new cron, the name `verification-reminder` and PIPELINE_TIME_ZONE. It returns a summary `{ recipients, sent, failed, stopped }`, or null when the run is skipped. Follow sendNewsletters: a `running` guard with a warning, reset in `finally`; in production without WWW_HOST, log an error and send nothing (API_HOST is not needed); outside production, fall back to `http://localhost:3001`. Loop over the recipients one by one with the same rate limiting and error handling as the newsletter sender, including building the email inside the try. Log the recipient count at the start and the counts at the end, without email addresses.

    SubscribersModule: add VerificationReminderService to providers. Do not export it and do not add module imports. Per the "Duplicates and missed runs" decision, do not touch the pipeline script, package.json scripts, controllers, migrations or the catch-up.

    Commit: `feat(api): remind unverified subscribers to confirm after 24 hours`.
  </action>
  <verify>
    <automated>cd /Users/halil.teker/Git/personal/readfyi.com/packages/api && npx jest subscribers/ && npx jest -t '^(?!.*sends the rendered issue followed by the unsubscribe footer)' && npx tsc --noEmit -p tsconfig.json && npx eslint src/common/schedule.ts src/email/bulk-send.ts src/newsletters/newsletter-sender.service.ts src/subscribers/subscribers.service.ts src/subscribers/subscribers.service.spec.ts src/subscribers/verification-reminder.service.ts src/subscribers/verification-reminder.service.spec.ts src/subscribers/subscribers.module.ts</automated>
  </verify>
  <done>The real SubscribersModule registers the 08:00 UTC job without a circular import, and the tests prove the window, the recipient filter, one email per person, and the failure, overlap and missing-host behavior. The newsletter sender behaves as before.</done>
</task>

<task type="auto">
  <name>Task 3: Update FLOW.md and check the production build</name>
  <files>FLOW.md</files>
  <action>
    Update FLOW.md in its current style and plain wording:
    - Intro: three daily jobs. Add a first table row: Verification reminder, 08:00 UTC, `VerificationReminderService.sendReminders`, emails people who signed up 24-48 hours before 08:00 UTC and have not confirmed yet.
    - The "run by hand" paragraph: it applies to Prepare, its sub-pipelines and Send; the reminder has no manual command.
    - Mermaid chart: add a separate subgraph for the 08:00 job, not connected to Prepare or Send, with three or four nodes: load the recipients (unverified, in the window, at least one active newsletter), send one email each via SES at about 14 per second, and stop on an account-level SES error. Use new node ids with the prefix VR, and quote labels like the existing nodes.
    - "Recovering from a crash or restart": add 08:00 to the times at which a run can be missed, and say that a missed reminder run is skipped for good: those people get no reminder, because the next day's window starts where the missed one ended.
    - Notes: one bullet on the reminder: the window is fixed to 08:00 UTC whatever the run time, nothing is saved about sent reminders, so two API instances would each send one, and people who removed all newsletters are skipped.

    Then run the build check in verify. It rebuilds the git-ignored dist folder and loads only the compiled email helper, so it proves that the template is in dist and that the helper finds it there. Do not start the built app.

    Commit: `docs: describe the verification reminder job in FLOW.md`.
  </action>
  <verify>
    <automated>cd /Users/halil.teker/Git/personal/readfyi.com/packages/api && grep -q 'three daily jobs' ../../FLOW.md && grep -q 'VerificationReminderService.sendReminders' ../../FLOW.md && npx nest build && test -f dist/assets/email-templates/verification-reminder.html && node -e "const assert = require('assert'); const { buildVerificationReminderEmail } = require('./dist/subscribers/confirmation-emails.js'); const e = buildVerificationReminderEmail({ uuid: 'u1', email: 'a@example.com' }, 'https://readfyi.com'); assert.equal(e.subject, 'Reminder: confirm your FYI subscription'); assert.ok(e.htmlBody.includes('https://readfyi.com/subscribers/verify?token=u1')); assert.ok(e.plainTextContent.includes('https://readfyi.com/subscribers/verify?token=u1'));" && git status --short</automated>
  </verify>
  <done>FLOW.md describes all three jobs, and the compiled code builds the reminder from the template in dist. `git status` shows no changes of yours left uncommitted, and TODOs.md is still modified and unstaged.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| API → SES → inbox | Unattended bulk mail to addresses nobody has confirmed |
| Database → email | Stored email addresses and uuids go into recipients and links |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|-----------|----------|-----------|----------|-------------|-----------------|
| T-oyb-01 | Denial of service | sendReminders loop | medium | mitigate | Sequential sends at NEWSLETTER_SEND_RATE (default 14/s); stop on AccountSuspendedException and SendingPausedException; no retry |
| T-oyb-02 | Tampering | Confirm and manage links | medium | mitigate | Send nothing in production without WWW_HOST, so no mail goes out with broken links; links contain only the host and the uuid |
| T-oyb-03 | Information disclosure | Recipients | high | mitigate | One `to` address per email, never cc or bcc; covered by a test |
| T-oyb-04 | Repudiation | Repeated reminders | low | mitigate | Fixed, half-open 24h window plus an overlap guard. Two instances each sending is accepted by the user |
| T-oyb-05 | Information disclosure | EmailService logs the email parameters, including the link | low | accept | Existing behavior for every email, outside this task |
| T-oyb-06 | Tampering | Tests or builds reaching real mail or data | high | mitigate | Specs use an unconnected DataSource, ignoreEnvFile and a mocked MailProvider; the API is never booted |

No packages are installed.
</threat_model>

<verification>
- All automated checks of the three tasks pass.
- From the repo root, `git diff --stat 2dee7f2 HEAD -- packages/api/src/db packages/api/src/scripts packages/api/src/pipeline packages/api/package.json packages/api/nest-cli.json packages/api/src/app.module.ts` prints nothing.
- `git log --oneline 2dee7f2..HEAD` shows the three commits, and none of them contains TODOs.md or .planning/STATE.md.
</verification>

<success_criteria>
- Every day at 08:00 UTC, each unverified subscriber from the 24-48h window with an active newsletter gets exactly one reminder from a running API instance.
- New signups get the same confirmation email as before, now with a plain-text version.
- Only the newsletter-sender footer test that already failed at 2dee7f2 still fails.
</success_criteria>

<output>
Create `.planning/quick/270101-oyb-add-verification-reminder-cron-at-08-00-/270101-oyb-SUMMARY.md` when done. Do not commit it; the orchestrator commits the docs.
</output>
