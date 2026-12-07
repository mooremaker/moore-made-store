import { beachDateLabel, beachHousePayments, beachWeeklyInstallments, easternDate } from "@/lib/beach-house-payments";
import { beachMoney, type beachBalances } from "@/lib/beach-house-tracker";
import styles from "./page.module.css";

export function WeeklyPaymentPlan({ balances, registeredAt, today }: {
  balances: ReturnType<typeof beachBalances>;
  registeredAt: string;
  today: string;
}) {
  const registered = easternDate(new Date(registeredAt));
  return (
    <div className={styles.pools}>
      {beachHousePayments.map((payment, index) => {
        const pool = balances.pools[index];
        const pendingApplies = Math.min(pool.remaining, pool.pending);
        const installments = beachWeeklyInstallments(pool.remaining - pendingApplies, payment.id, today, registered);
        return (
          <article className={styles.pool} key={payment.key}>
            <h4>{payment.label} pool</h4>
            <p>{beachMoney(pool.remaining)} remaining · <time dateTime={payment.id}>{beachDateLabel(payment.id)}</time></p>
            {pendingApplies > 0 && <p>Suggestions assume your pending payments are confirmed.</p>}
            {installments.length ? (
              <ul className={styles.installments}>
                {installments.map(({ date, cents }) => (
                  <li key={date}><time dateTime={date}>{date === today ? "Today" : beachDateLabel(date)}</time><strong>{beachMoney(cents)}</strong></li>
                ))}
              </ul>
            ) : <p>{pool.remaining ? "Pending payments cover the remaining balance." : "Paid in full"}</p>}
          </article>
        );
      })}
    </div>
  );
}
