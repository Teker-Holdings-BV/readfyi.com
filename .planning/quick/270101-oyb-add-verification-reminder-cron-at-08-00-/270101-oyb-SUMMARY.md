---
phase: quick-270101-oyb
plan: 01
subsystem: api/subscribers
tags: [cron, email, ses, double-opt-in]
status: complete
completed: 2027-01-01
requirements-completed: [QUICK-270101-oyb]
requires:
  - SubscribersModule importing EmailModule
provides:
  - verification-reminder cron at 08:00 UTC
  - buildConfirmSignupEmail and buildVerificationReminderEmail (HTML + plain text)
  - src/email/bulk-send.ts, shared with the newsletter sender
key-files:
  created:
    - packages/api/src/assets/email-templates/verification-reminder.html
    - packages/api/src/subscribers/confirmation-emails.ts
    - packages/api/src/subscribers/confirmation-emails.spec.ts
    - packages/api/src/subscribers/subscribers.service.spec.ts
    - packages/api/src/subscribers/verification-reminder.service.ts
    - packages/api/src/subscribers/verification-reminder.service.spec.ts
    - packages/api/src/email/bulk-send.ts
  modified:
    - packages/api/src/subscribers/subscribers.controller.ts
    - packages/api/src/subscribers/subscribers.subscriber.ts
    - packages/api/src/subscribers/subscribers.service.ts
    - packages/api/src/subscribers/subscribers.module.ts
    - packages/api/src/common/schedule.ts
    - packages/api/src/newsletters/newsletter-sender.service.ts
    - FLOW.md
key-decisions:
  - "Reminder window is fixed to 08:00 UTC of the run's UTC day, half-open, so nothing about sent reminders is saved"
  - "Both confirmation emails are built by one helper and have a plain-text version"
---

# Quick Task 270101-oyb: Verification reminder cron Summary

A daily `verification-reminder` cron at 08:00 UTC emails unverified subscribers who signed up 24-48h before 08:00 and still have a newsletter. The signup confirmation email now also has a plain-text version, with unchanged HTML and subject.

## Commits

| Task | Commit | Message |
|------|--------|---------|
| 1 | d7e9aa6 | feat(api): add plain text to the confirmation email and build it in one place |
| 2 | f5d93fb | feat(api): remind unverified subscribers to confirm after 24 hours |
| 3 | ee6ca4d | docs: describe the verification reminder job in FLOW.md |

Not pushed, no PR.

## Test results

- Full suite: 274 passed, 1 failed, 275 total (25 suites, 1 failing).
- The failure is `NewsletterSenderService > sends the rendered issue followed by the unsubscribe footer`. The spec does not expect the "PS: How would you rate this issue" line, which was already in the sender at 2dee7f2. It was not fixed (out of scope).
- `tsc --noEmit` passes. ESLint passes on the touched `.ts` files.
- `nest build` passes; the compiled helper builds the reminder from the template in `dist`.
- `confirm-signup.html` is unchanged. No changes in db, scripts, pipeline, `package.json`, `nest-cli.json` or `app.module.ts`.

## Not verified

- The query has not run against a real Postgres; its SQL was checked with an unconnected DataSource.
- The cron was never fired by the scheduler, and no email was sent or viewed in a mail client.
- The API / AppModule was never booted; only SubscribersModule was wired in a test.
- The new Mermaid subgraph in FLOW.md was not rendered.

## Deviations from Plan

- TDD: each spec was written and seen failing before its implementation, but there are no separate `test(...)` commits. The plan asks for three commits, one per task.
- Prettier formatting was applied to the new or edited files after ESLint reported it.
- STATE.md and ROADMAP.md were not updated, as instructed.

No auto-fixed bugs, no auth gates, no packages installed.

## Behavior to know

- Only signups inside the 24-48h window are reminded. Older unverified subscribers get none, including at the first run after deploy.

## Known Stubs

None.

## Self-Check: PASSED

- The created files are part of commits d7e9aa6 and f5d93fb.
- Commits d7e9aa6, f5d93fb and ee6ca4d are in `git log`.
- TODOs.md and .planning/STATE.md are still modified and unstaged.
