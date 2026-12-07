# Beach House 2027 reminder campaign

The existing portal lives at `https://mooremade.store/beach-house-2027`. Participants sign in and register with their existing Moore Made account. All campaign recipients must already have an active beach house email subscription.

| Deadline | Eastern reminder dates |
| --- | --- |
| January 15, 2027 | January 1, 8, 14, 15 |
| April 12, 2027 | March 29, April 5, 12 |

January sends a registration prompt to opted-in addresses without a trip profile. Payment reminders go to approved participants with an outstanding balance for the current campaign, including any unpaid January balance during the April campaign. Pending room assignments and inactive profiles receive neither. Only confirmed contributions suppress a payment reminder.

## Rollout

1. Verify the existing reminder and tracker SQL patches are installed. Apply `supabase/beach_house_2027_campaign.sql` before deploying the app update. It adds a campaign identifier to the delivery ledger, preserves old deliveries, and allows the one-day reminder. It does not change subscriptions, contributions, room shares, or access policies.
2. Keep the existing Vercel daily job in `vercel.json` at 14:00 UTC. The endpoint uses Eastern dates and selects only the dates in the table. Confirm there are no separately configured jobs sending the former installment reminders.
3. Use the existing production values for `CRON_SECRET`, `BEACH_HOUSE_TRACKER_ENABLED=true`, `BEACH_HOUSE_REMINDERS_ENABLED=true`, the server Supabase credentials, and the Resend sender settings. The sender requires a Vercel production deployment. Keep the production mailing list out of test fixtures.
4. Run `node --test tests/beach-house-2027.test.cjs` and `npx tsc --noEmit`. The campaign tests use fixture data and a stubbed email sender.

The database reserves one delivery per subscriber, campaign, deadline, and offset. Retries reuse the same delivery ID as the mail provider?s idempotency key. Scheduled sends are limited to the current Eastern date, with no backfill.
