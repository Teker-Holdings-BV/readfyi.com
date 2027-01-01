# Quick Task 270101-oyb: Add verification-reminder cron at 08:00 UTC - Context

**Gathered:** 2027-01-01
**Status:** Ready for planning

<domain>
## Task Boundary

Add a daily cron job named `verification-reminder` to `packages/api`. It finds
`subscribers` with `verifiedAt` null, created between 24 and 48 hours ago, and
emails each of them a reminder to confirm, in the format of
`src/assets/email-templates/confirm-signup.html` but with a reminding tone.

</domain>

<decisions>
## Implementation Decisions (locked by the user)

### Schedule
- 08:00 UTC daily, cron name `verification-reminder`. Constant in `src/common/schedule.ts`, using `PIPELINE_TIME_ZONE`.
- The 24-48h window is measured from that day's fixed 08:00 UTC, not from the actual run time.

### Recipients
- `verifiedAt` null, in the window, not soft-deleted, AND at least one active (not soft-deleted) subscription. People who removed all newsletters are skipped.
- One email per subscriber, however many newsletters they subscribed to.

### Duplicates and missed runs
- Time window only. NO new column, NO migration, no saved sent date. The user accepts that two API instances could each send.
- NO manual command, script or endpoint to run this job. NO startup catch-up. A missed 08:00 run is skipped.

### Send failures
- Same as the newsletter sender: log, continue with the next person, no retry; stop the run on account-level SES errors (AccountSuspendedException, SendingPausedException).

### Email
- Subject, exactly: `Reminder: confirm your FYI subscription`
- Opening text, exactly: "Just a reminder: your FYI subscription isn't confirmed yet." then "👉 Click the button below to confirm it."
- Everything else stays as in confirm-signup.html: "Hi,", yellow button, fallback link, the "Reply to this email with “YES”" paragraph, sign-off, and the "Didn't signup? ... manage your subscriptions or unsubscribe" footer links.
- No List-Unsubscribe header and no new unsubscribe endpoint.
- Plain-text version for the reminder AND for the existing signup confirmation email. The signup email's HTML and subject do not change.

### Claude's Discretion
- Half-open window (`createdAt > 08:00 - 48h` and `createdAt <= 08:00 - 24h`), so consecutive days neither overlap nor leave gaps.
- The signup email is sent from two places with duplicated code: `subscribers.subscriber.ts` (afterInsert) and `subscribers.controller.ts` (send-verification). Both need the plain text, so build both emails in one small shared helper.
- Reuse the newsletter sender's approach for the overlap guard, the SES send rate (`NEWSLETTER_SEND_RATE`, default 14/s), and aborting in production when `WWW_HOST` is missing. Keep refactoring of the newsletter sender minimal.

</decisions>

<specifics>
## Specific Ideas

- Patterns to follow: `src/newsletters/newsletter-sender.service.ts` and its spec (including the cron metadata test), `SubscriptionsService.findActiveRecipients`.
- Update the docs that say there are two daily jobs: `FLOW.md` and the header comment in `src/common/schedule.ts`.
- `TODOs.md` has the user's uncommitted edits: do not edit, stage or commit it.
- Never send real emails or run the API against a real database while testing.

</specifics>

<canonical_refs>
## Canonical References

- `FLOW.md`

</canonical_refs>
