import { timingSafeEqual } from "node:crypto";
import { beachEmailPage, beachHouseEmailReady, beachHouseEmailSendingAllowed, emailLink, sendBeachEmail } from "@/lib/beach-house-email";
import { beachDateLabel, dueReminders, easternDate } from "@/lib/beach-house-payments";
import { publicSiteUrl } from "@/lib/email";
import { beachBalances } from "@/lib/beach-house-tracker";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const maxDuration = 60;

const campaign = "2027-deadlines";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const supplied = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret || ""}`);
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return new Response("Unauthorized", { status: 401 });
  if (!beachHouseEmailSendingAllowed()) return Response.json({ skipped: "Email sending disabled outside production" });
  const events = dueReminders(easternDate());
  if (!events.length) return Response.json({ sent: 0 });
  if (!beachHouseEmailReady() || process.env.BEACH_HOUSE_TRACKER_ENABLED !== "true") return Response.json({ error: "Reminder campaign not configured." }, { status: 503 });

  let sent = 0;
  let failed = 0;
  try {
    const db = getSupabaseAdmin();
    for (let start = 0; ; start += 100) {
      const { data: subscribers, error } = await db.from("beach_house_subscribers").select("id,email,unsubscribe_token").eq("status", "active").order("id").range(start, start + 99);
      if (error) throw error;
      for (const subscriber of subscribers || []) {
        const member = await db.from("beach_house_members").select("user_id,share_people,status").eq("email", subscriber.email).maybeSingle();
        if (member.error) throw member.error;
        if (member.data && member.data.status !== "active") continue;
        const registration = !member.data;
        const portal = `${publicSiteUrl()}/beach-house-2027#my-progress`;
        for (const { payment, days } of events) {
          if (registration && payment.key !== "january") continue;
          if (member.data) {
            const records = await db.from("beach_house_contributions").select("pool_key,amount_cents,status").eq("member_id", member.data.user_id).eq("status", "confirmed");
            if (records.error) throw records.error;
            const balances = beachBalances(member.data.share_people === 1 ? 1 : 2, records.data || []);
            const needsPayment = balances.pools.some((pool) => pool.remaining > 0 && (pool.key === payment.key || payment.key === "april"));
            if (!needsPayment) continue;
          }

          const now = new Date().toISOString();
          const lock = new Date(Date.now() + 5 * 60000).toISOString();
          const delivery = { subscriber_id: subscriber.id, payment_date: payment.id, days_before: days, campaign, locked_until: lock };
          const inserted = await db.from("beach_house_reminder_deliveries").insert(delivery).select("id").single();
          let deliveryId = inserted.data?.id;
          if (inserted.error?.code === "23505") {
            const claimed = await db.from("beach_house_reminder_deliveries").update({ locked_until: lock }).eq("subscriber_id", subscriber.id).eq("payment_date", payment.id).eq("days_before", days).eq("campaign", campaign).is("sent_at", null).lt("locked_until", now).select("id").maybeSingle();
            if (claimed.error) throw claimed.error;
            deliveryId = claimed.data?.id;
            if (!deliveryId) continue;
          } else if (inserted.error) throw inserted.error;
          if (!deliveryId) throw new Error("Delivery could not be reserved.");

          try {
            const { data: active, error: activeError } = await db.from("beach_house_subscribers").select("id").eq("id", subscriber.id).eq("status", "active").maybeSingle();
            if (activeError) throw activeError;
            if (!active) continue;
            const date = beachDateLabel(payment.id);
            const subject = registration ? `Register for Beach House 2027 by ${date}` : `Beach House 2027 payment reminder for ${date}`;
            const content = registration
              ? `<p>Please sign in and register for the Ocean City trip. The first payment deadline is <strong>${date}</strong>.</p><p>${emailLink(portal, "Register for the trip")}</p>`
              : `<p>The ${payment.label} payment deadline is <strong>${date}</strong>. Your tracker shows what remains in each pool, your suggested weekly payments, and your payment history.</p><p>${emailLink(portal, "View your balance and payment instructions")}</p>`;
            const unsubscribe = `<p>${emailLink(beachEmailPage(subscriber.unsubscribe_token, "unsubscribe"), "Unsubscribe from these reminders")}</p>`;
            const providerId = await sendBeachEmail(subscriber.email, subject, content + unsubscribe, `beach/${deliveryId}`);
            const updated = await db.from("beach_house_reminder_deliveries").update({ sent_at: new Date().toISOString(), provider_id: providerId }).eq("id", deliveryId);
            if (updated.error) throw updated.error;
            sent++;
          } catch {
            await db.from("beach_house_reminder_deliveries").update({ locked_until: new Date().toISOString() }).eq("id", deliveryId).is("sent_at", null);
            failed++;
          }
        }
      }
      if (!subscribers || subscribers.length < 100) break;
    }
    if (failed) console.error("Beach house reminders had delivery failures.");
    return Response.json({ sent, failed }, { status: failed ? 503 : 200 });
  } catch {
    console.error("Beach house reminder job could not be completed.");
    return Response.json({ error: "Reminder job failed.", sent, failed }, { status: 503 });
  }
}
