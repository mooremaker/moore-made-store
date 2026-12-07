import type { Metadata } from "next";
import { beachDateLabel, beachHousePayments, beachWeeksRemaining, easternDate } from "@/lib/beach-house-payments";
import { beachMoney } from "@/lib/beach-house-tracker";
import SavedTracker from "./SavedTracker";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Beach House 2027 | Payment Plan",
  description: "Registration, payment deadlines, and weekly plans for our Ocean City beach week.",
  robots: { index: false, follow: false },
};

export default function BeachHousePage() {
  const today = easternDate();
  const trackerEnabled = process.env.BEACH_HOUSE_TRACKER_ENABLED === "true";
  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <span className={styles.eyebrow}>Ocean City, New Jersey · June 12–19, 2027</span>
        <h1>Beach House 2027</h1>
        <div className={styles.pools}>
          {beachHousePayments.map((payment) => {
            const weeks = beachWeeksRemaining(today, payment.id);
            return <article className={styles.pool} key={payment.key}>
              <span>{payment.label === "January" ? "First payment deadline" : "Final payment deadline"}</span>
              <h2><time dateTime={payment.id}>{beachDateLabel(payment.id)}</time></h2>
              <span>{weeks > 0 ? `${weeks} ${weeks === 1 ? "week" : "weeks"} remaining (rounded up)` : today === payment.id ? "Due today" : "Deadline passed"}</span>
            </article>;
          })}
        </div>
      </header>

      <SavedTracker enabled={trackerEnabled} remindersEnabled={process.env.BEACH_HOUSE_REMINDERS_ENABLED === "true"} />

      <section className={styles.section} aria-labelledby="pay-heading">
        <h2 id="pay-heading">Pay in Cash App</h2>
        <p>Choose a pool below and enter the amount you want to pay. You can pay in smaller amounts, pay early, or cover your full share by paying each pool separately. After paying, record your contribution in your tracker for Sal to confirm.</p>
        <div className={styles.pools}>
          {beachHousePayments.map((payment) => <article className={styles.pool} key={payment.key}>
            <h3>{payment.label} pool</h3>
            <p><strong>{beachMoney(payment.roomCents)} per room</strong> · {beachMoney(payment.roomCents / 2)} each when two people share.</p>
            <a className={styles.button} href={payment.href}>Open {payment.label} pool</a>
          </article>)}
        </div>
        <p className={styles.small}>The $500 deposit has been paid. The rounded room shares include $3 across all four rooms toward processing fees.</p>
        <p className={styles.small}>Contact Sal if you need help with your share or payment.</p>
      </section>
    </div>
  );
}
