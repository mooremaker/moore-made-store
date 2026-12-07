const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(path, mocks = {}, env = {}, now = Date) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, Response, Buffer, Date: now, process: { env }, console,
    require: (name) => Object.hasOwn(mocks, name) ? mocks[name] : require(name),
  }, { filename: path });
  return exports;
}

const payments = load("lib/beach-house-payments.ts");
const tracker = load("lib/beach-house-tracker.ts", { "@/lib/beach-house-payments": payments });
const dateOf = (date) => date.toISOString().slice(0, 10);

test("all campaign dates, old dates, year boundaries, and Eastern rollover", () => {
  const dates = [];
  for (const day = new Date("2026-10-01"); dateOf(day) <= "2028-04-13"; day.setUTCDate(day.getUTCDate() + 1)) {
    if (payments.dueReminders(dateOf(day)).length) dates.push(dateOf(day));
  }
  assert.deepEqual(dates, ["2027-01-01", "2027-01-08", "2027-01-14", "2027-01-15", "2027-03-29", "2027-04-05", "2027-04-12"]);
  assert.equal(payments.easternDate(new Date("2027-01-15T04:59Z")), "2027-01-14");
  assert.equal(payments.easternDate(new Date("2027-04-12T04:00Z")), "2027-04-12");
});

test("weekly amounts preserve exact cents, including late registration and overdue payments", () => {
  const plan = payments.beachWeeklyInstallments(25001, "2027-01-15", "2026-12-07", "2027-01-01");
  assert.deepEqual(Array.from(plan, ({ date, cents }) => [date, cents]), [["2027-01-08", 12501], ["2027-01-15", 12500]]);
  assert.equal(payments.beachWeeksRemaining("2026-12-07", "2027-01-15"), 6);
  assert.equal(payments.beachWeeklyInstallments(1, "2027-01-15", "2026-12-07", "2026-12-07").length, 1);
  assert.equal(payments.beachWeeklyInstallments(0, "2027-01-15", "2027-01-15", "2026-12-07").length, 0);
  const overdue = payments.beachWeeklyInstallments(951, "2027-01-15", "2027-01-17", "2027-01-17");
  assert.equal(overdue[0].date, "2027-01-17");
  assert.equal(overdue[0].cents, 951);
});

test("confirmed partial, early, and full payments change only their own pool; pending and rejected stay separate", () => {
  const records = [
    { pool_key: "january", amount_cents: 5001, status: "confirmed" },
    { pool_key: "january", amount_cents: 2000, status: "pending" },
    { pool_key: "january", amount_cents: 10000, status: "rejected" },
    { pool_key: "april", amount_cents: 23101, status: "confirmed" },
  ];
  const half = tracker.beachBalances(2, records);
  assert.equal(half.goal, 48100);
  assert.equal(half.remaining, 19999);
  assert.equal(half.pending, 2000);
  assert.equal(half.pools[1].remaining, 0);
  assert.equal(tracker.beachBalances(1, []).goal, 96200);
  const plan = payments.beachWeeklyInstallments(half.remaining, "2027-01-15", "2026-12-07", "2026-12-07");
  assert.equal(plan.reduce((total, row) => total + row.cents, 0), 19999);
});

function mockDb(tables, conflict) {
  return {
    from(table) {
      const rows = tables[table];
      const conditions = [];
      let operation = "select";
      let limit = [0, Infinity];
      let payload;
      const execute = () => {
        if (operation === "insert") {
          if (rows.some((row) => conflict(table, row, payload))) return { error: { code: "23505" } };
          const entry = { id: `fixture-${rows.length + 1}`, status: "pending", sent_at: null, ...payload };
          rows.push(entry);
          return { data: [entry] };
        }
        const selected = rows.filter((row) => conditions.every((condition) => condition(row))).slice(...limit);
        if (operation === "update") selected.forEach((row) => Object.assign(row, payload));
        return { data: selected };
      };
      const one = async () => {
        const result = execute();
        return { ...result, data: result.data?.[0] ?? null };
      };
      return {
        select() { return this; },
        eq(key, value) { conditions.push((row) => row[key] === value); return this; },
        is(key, value) { return this.eq(key, value); },
        lt(key, value) { conditions.push((row) => row[key] < value); return this; },
        order() { return this; },
        range(from, to) { limit = [from, to + 1]; return this; },
        insert(value) { operation = "insert"; payload = value; return this; },
        update(value) { operation = "update"; payload = value; return this; },
        single: one,
        maybeSingle: one,
        then(resolve, reject) { return Promise.resolve(execute()).then(resolve, reject); },
      };
    },
  };
}

const enabled = { BEACH_HOUSE_TRACKER_ENABLED: "true", CRON_SECRET: "fixture-secret" };
const common = { "@/lib/beach-house-payments": payments, "@/lib/beach-house-tracker": tracker };
const fixedTime = (date) => class extends Date {
  constructor(...args) { super(...(args.length ? args : [date])); }
  static now() { return Date.parse(date); }
};

test("registration requires verified sign-in, handles duplicate profiles, and records only owner payments", async () => {
  const tables = { beach_house_members: [], beach_house_contributions: [] };
  const db = mockDb(tables, (table, a, b) => table === "beach_house_members" ? a.user_id === b.user_id : a.id === b.id);
  const prefs = [];
  let user = null;
  const route = load("app/api/beach-house-2027/tracker/route.ts", {
    ...common,
    "@/lib/auth": { getCurrentUser: async () => user },
    "@/lib/supabase-admin": { getSupabaseAdmin: () => db },
    "@/lib/beach-house-email": { sameOrigin: (request) => request.headers.get("origin") === "https://fixture.test" },
    "@/lib/beach-house-reminder-preferences": { setBeachReminderPreference: async (...args) => prefs.push(args) },
  }, enabled, fixedTime("2026-12-07T14:00Z"));
  const post = (body, origin = "https://fixture.test") => route.POST(new Request("https://fixture.test", { method: "POST", headers: { origin }, body: JSON.stringify(body) }));
  const join = { action: "join", name: "Fixture", cashAppName: "$fixture", sharePeople: 2, reminders: true, user_id: "spoofed" };
  assert.equal((await post(join, "https://other.test")).status, 403);
  assert.equal((await post(join)).status, 401);
  user = { id: "owner", email: "Fixture@example.test", email_confirmed_at: "2026-12-07" };
  assert.equal((await post({ ...join, sharePeople: 3 })).status, 400);
  assert.equal((await post(join)).status, 200);
  assert.equal(tables.beach_house_members[0].user_id, "owner");
  assert.deepEqual(prefs, [["Fixture@example.test", true]]);
  assert.equal((await post(join)).status, 409);
  const report = { action: "report", id: "00000000-0000-4000-8000-000000000001", amount: "50.01", date: "2026-12-01", pool: "april", status: "confirmed", member_id: "spoofed" };
  assert.equal((await post(report)).status, 403);
  tables.beach_house_members[0].status = "active";
  assert.equal((await post({ ...report, amount: "50.001" })).status, 400);
  assert.equal((await post(report)).status, 200);
  assert.equal((await post(report)).status, 200);
  assert.equal(tables.beach_house_contributions.length, 1);
  assert.equal(tables.beach_house_contributions[0].member_id, "owner");
  assert.equal(tables.beach_house_contributions[0].status, "pending");
  assert.equal(tables.beach_house_contributions[0].amount_cents, 5001);
});

test("campaign selects the right recipients, preserves April, and deduplicates concurrent cron calls", async () => {
  const everyone = ["unregistered", "payer", "paid", "inactive", "pending", "stopped"];
  const tables = {
    beach_house_subscribers: everyone.map((id) => ({ id, email: id, unsubscribe_token: "fixture", status: id === "stopped" ? "stopped" : "active" })),
    beach_house_members: everyone.slice(1, -1).map((id) => ({ email: id, user_id: id, share_people: 2, status: ["pending", "inactive"].includes(id) ? id : "active" })),
    beach_house_contributions: [
      { member_id: "paid", pool_key: "january", status: "confirmed", amount_cents: 25000 },
      { member_id: "paid", pool_key: "april", status: "confirmed", amount_cents: 23100 },
      { member_id: "payer", pool_key: "january", status: "pending", amount_cents: 25000 },
    ],
    beach_house_reminder_deliveries: [{ id: "old", subscriber_id: "payer", campaign: "legacy", payment_date: "2027-01-15", days_before: 0, sent_at: "fixture" }],
  };
  const db = mockDb(tables, (table, a, b) => table === "beach_house_reminder_deliveries" &&
    ["subscriber_id", "payment_date", "days_before", "campaign"].every((field) => a[field] === b[field]));
  const sent = [];
  let sendingAllowed = false;
  const route = (date) => load("app/api/beach-house-2027/reminders/route.ts", {
    ...common,
    "@/lib/beach-house-payments": { ...payments, easternDate: () => payments.easternDate(new Date(date)) },
    "@/lib/supabase-admin": { getSupabaseAdmin: () => db },
    "@/lib/email": { publicSiteUrl: () => "https://fixture.test" },
    "@/lib/beach-house-email": {
      beachHouseEmailSendingAllowed: () => sendingAllowed,
      beachHouseEmailReady: () => true,
      emailLink: (_, label) => label,
      beachEmailPage: () => "https://fixture.test/unsubscribe",
      sendBeachEmail: async (email, subject, html, key) => { sent.push({ email, subject, key }); return key; },
    },
  }, enabled, fixedTime(date));
  const request = new Request("https://fixture.test", { headers: { authorization: "Bearer fixture-secret" } });
  const january = route("2027-01-15T14:00Z");
  assert.equal((await january.GET(new Request("https://fixture.test"))).status, 401);
  await january.GET(request);
  assert.equal(sent.length, 0);
  sendingAllowed = true;
  const calls = await Promise.all([january.GET(request), january.GET(request)]);
  assert.ok(calls.every((response) => response.ok));
  assert.deepEqual(sent.map(({ email }) => email).sort(), ["payer", "unregistered"]);
  assert.match(sent.find(({ email }) => email === "unregistered").subject, /Register/);
  assert.match(sent.find(({ email }) => email === "payer").subject, /payment reminder/);
  await january.GET(request);
  assert.equal(sent.length, 2);
  await route("2027-04-05T14:00Z").GET(request);
  assert.deepEqual(sent.map(({ email }) => email).sort(), ["payer", "payer", "unregistered"]);
  assert.equal(new Set(sent.map(({ key }) => key)).size, 3);
});
