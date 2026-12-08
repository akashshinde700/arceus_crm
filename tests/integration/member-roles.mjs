// Member-role (REP) authorization check against a running server WITH auth on.
//
//   1. start a server with a throwaway secret, e.g. the production build:
//        npm run build
//        cd .next/standalone && PORT=3002 HOSTNAME=127.0.0.1 CRM_API_SECRET=<tmp> node server.js
//   2. CRM_API_SECRET=<tmp> BASE_URL=http://127.0.0.1:3002 node tests/integration/member-roles.mjs
//
// Creates a temporary REP member + temporary deals and removes them at the
// end. No WhatsApp / email is sent (the sender check refuses before a send).
// It writes data, so it refuses a non-local host unless ALLOW_REMOTE=1.

const B = (process.env.BASE_URL || "http://127.0.0.1:3002").replace(/\/$/, "");
const SECRET = (process.env.CRM_API_SECRET || "").trim();
if (!SECRET) {
  console.error("Set CRM_API_SECRET to the secret the server was started with.");
  process.exit(2);
}
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(B) && process.env.ALLOW_REMOTE !== "1") {
  console.error(`Refusing to write test data to ${B} (set ALLOW_REMOTE=1 to override).`);
  process.exit(2);
}
const results = [];
const rec = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  -> ${detail}` : ""}`);
};
async function call(method, path, { cookie, body } = {}) {
  const res = await fetch(B + path, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, setCookie: res.headers.get("set-cookie"), location: res.headers.get("location") };
}
const ck = (sc) => (sc || "").split(";")[0];
const short = (r) => `${r.status} ${(r.json && (r.json.error || "")) || ""}`.trim().slice(0, 110);

let A = "", R = "", rep = null, other = null, otherCreated = false;
const dealIds = [];
try {
  // 1. anonymous
  let r = await call("GET", "/api/contacts");
  rec("anon GET /api/contacts -> 401", r.status === 401, short(r));
  r = await call("GET", "/");
  rec("anon GET / -> redirect to /login", [302, 303, 307, 308].includes(r.status) && /\/login/.test(r.location || ""), `${r.status} ${r.location}`);

  // 2. admin (API secret) session
  r = await call("POST", "/api/auth", { body: { secret: "definitely-wrong" } });
  rec("admin login wrong secret -> 401", r.status === 401, short(r));
  r = await call("POST", "/api/auth", { body: { secret: SECRET } });
  A = ck(r.setCookie);
  rec("admin login -> 200 + cookie", r.status === 200 && !!A, short(r));

  // 3. temp REP + a teammate to assign things to
  const team = (await call("GET", "/api/team", { cookie: A })).json || [];
  other = team.find((m) => m.active !== false) || null;
  if (!other) {
    const o = await call("POST", "/api/team", { cookie: A, body: { name: "QA Other (temp)", email: `qa-other-${Date.now()}@example.test`, role: "REP" } });
    other = o.json; otherCreated = true;
  }
  r = await call("POST", "/api/team", { cookie: A, body: { name: "QA Rep (temp)", email: `qa-rep-${Date.now()}@example.test`, role: "REP" } });
  rep = r.json;
  rec("admin creates REP member -> 201", r.status === 201 && !!rep?.id, short(r));
  rec("member payload has no passwordHash", rep && !("passwordHash" in rep));
  const PASS = "QaRep-Temp-2026!x";
  r = await call("PATCH", `/api/team/${rep.id}`, { cookie: A, body: { password: PASS } });
  rec("admin sets REP password -> 200", r.status === 200, short(r));

  // 4. REP login
  r = await call("POST", "/api/auth/login", { body: { email: rep.email, password: "wrong-password-123" } });
  rec("REP login wrong password -> 401", r.status === 401, short(r));
  r = await call("POST", "/api/auth/login", { body: { email: rep.email, password: PASS } });
  R = ck(r.setCookie);
  rec("REP login -> 200 + cookie", r.status === 200 && !!R && r.json?.user?.role === "REP", short(r));
  r = await call("GET", "/api/auth", { cookie: R });
  rec("REP session resolves to the REP", r.json?.authenticated === true && r.json?.userId === rep.id, JSON.stringify({ a: r.json?.authenticated, isAdmin: r.json?.isAdmin, role: r.json?.role }));

  // 5. admin-only surfaces refuse the REP
  r = await call("PUT", "/api/settings", { cookie: R, body: { companyName: "hacked" } });
  rec("REP PUT /api/settings -> 403", r.status === 403, short(r));
  r = await call("GET", "/api/settings", { cookie: R });
  const leaked = r.json && ["evolutionApiKey", "smtpPass", "openaiApiKey", "anthropicApiKey"].some((k) => typeof r.json[k] === "string" && r.json[k] && !/^\*+$|•/.test(r.json[k]));
  rec("REP GET /api/settings leaks no secret values", r.status !== 200 || !leaked, `${r.status}`);
  r = await call("POST", "/api/team", { cookie: R, body: { name: "x", email: `x-${Date.now()}@example.test`, role: "ADMIN" } });
  rec("REP POST /api/team -> 403", r.status === 403, short(r));
  r = await call("PATCH", `/api/team/${rep.id}`, { cookie: R, body: { role: "ADMIN" } });
  rec("REP cannot self-promote to ADMIN -> 403", r.status === 403, short(r));
  r = await call("PATCH", `/api/team/${other.id}`, { cookie: R, body: { name: "renamed by rep" } });
  rec("REP cannot edit a teammate -> 403", r.status === 403, short(r));
  r = await call("GET", "/api/autopilot/health", { cookie: R });
  rec("REP GET /api/autopilot/health -> 403 (admin-only)", r.status === 403, short(r));
  r = await call("GET", "/api/autopilot/health", { cookie: A });
  rec("admin GET /api/autopilot/health -> 200", r.status === 200, short(r));

  // 6. deals
  r = await call("POST", "/api/deals", { cookie: R, body: { title: "QA deal for other (temp)", assignedToId: other.id } });
  if (r.json?.id) dealIds.push(r.json.id);
  rec("REP creates deal for someone else -> 403", r.status === 403, short(r));
  r = await call("POST", "/api/deals", { cookie: R, body: { title: "QA rep deal (temp)" } });
  const repDeal = r.json; if (repDeal?.id) dealIds.push(repDeal.id);
  rec("REP creates own deal -> 201, self-assigned", r.status === 201 && repDeal?.assignedToId === rep.id, `${r.status} assigned=${repDeal?.assignedToId === rep.id ? "rep" : repDeal?.assignedToId}`);
  r = await call("PATCH", `/api/deals/${repDeal.id}`, { cookie: R, body: { assignedToId: other.id } });
  rec("REP reassigns deal -> 403", r.status === 403, short(r));
  r = await call("PATCH", `/api/deals/${repDeal.id}`, { cookie: R, body: { stage: "BOGUS" } });
  rec("REP invalid stage -> 400", r.status === 400, short(r));
  r = await call("PATCH", `/api/deals/${repDeal.id}`, { cookie: R, body: { title: "QA rep deal renamed (temp)" } });
  rec("REP edits own deal -> 200", r.status === 200, short(r));
  r = await call("DELETE", `/api/deals/${repDeal.id}`, { cookie: R });
  rec("REP deletes deal -> 403", r.status === 403, short(r));
  r = await call("POST", "/api/deals", { cookie: A, body: { title: "QA other's deal (temp)", assignedToId: other.id } });
  const otherDeal = r.json; if (otherDeal?.id) dealIds.push(otherDeal.id);
  rec("admin creates deal for teammate -> 201", r.status === 201 && otherDeal?.assignedToId === other.id, short(r));
  r = await call("PATCH", `/api/deals/${otherDeal.id}`, { cookie: R, body: { title: "stolen" } });
  rec("REP edits teammate's deal -> 404", r.status === 404, short(r));

  // 7. campaigns (no message is sent: the sender check refuses first)
  r = await call("POST", "/api/campaigns", { cookie: R, body: { channel: "WHATSAPP", name: "QA rep WA (temp)", body: "hi", audience: { scope: "ALL" } } });
  if (r.json?.id || r.json?.campaign?.id) console.log("  !! campaign created unexpectedly", r.json?.id || r.json?.campaign?.id);
  rec("REP WhatsApp campaign without own number -> refused (409/400)", [400, 409].includes(r.status), short(r));
  r = await call("GET", "/api/campaigns", { cookie: R });
  const list = Array.isArray(r.json) ? r.json : r.json?.campaigns || [];
  rec("REP sees only own campaigns", r.status === 200 && list.every((c) => c.createdById === rep.id), `${r.status} n=${list.length}`);

  // 8. lead groups: callers are pinned to their own leads
  r = await call("GET", "/api/lead-groups?channel=WHATSAPP&scope=ALL", { cookie: R });
  rec("REP lead-groups scope=ALL is pinned to own leads", r.status === 200 && r.json?.scope !== "ALL", `${r.status} scope=${r.json?.scope} label=${r.json?.scopeLabel}`);
  r = await call("GET", "/api/lead-groups?channel=WHATSAPP&scope=ALL", { cookie: A });
  rec("admin lead-groups scope=ALL -> ALL", r.status === 200 && r.json?.scope === "ALL", `${r.status} scope=${r.json?.scope}`);

  // 9. follow-ups: REP sees only own ("mine")
  r = await call("GET", "/api/followups", { cookie: R });
  const fus = Array.isArray(r.json) ? r.json : [];
  rec("REP follow-ups list only own/unassigned", r.status === 200 && fus.every((f) => !f.assignedToId || f.assignedToId === rep.id), `${r.status} n=${fus.length}`);
} catch (e) {
  rec("script crashed", false, e instanceof Error ? e.stack : String(e));
} finally {
  for (const id of dealIds) await call("DELETE", `/api/deals/${id}`, { cookie: A });
  if (rep?.id) {
    const d = await call("DELETE", `/api/team/${rep.id}`, { cookie: A });
    rec("cleanup: temp REP deleted", d.status === 200, short(d));
    // the proxy caches a member lookup for 30 s -> wait past it
    await new Promise((r) => setTimeout(r, 31_000));
    const after = await call("GET", "/api/contacts?limit=1", { cookie: R });
    rec("deleted REP's cookie no longer works on the API (after 30 s cache)", after.status === 401 && /arceus_session=;/.test(after.setCookie || ""), short(after));
    const page = await call("GET", "/", { cookie: R });
    rec("deleted REP's cookie: page -> /login + cookie cleared", page.status === 307 && /\/login/.test(page.location || "") && /arceus_session=;/.test(page.setCookie || ""), `${page.status} ${page.location}`);
    const login = await call("GET", "/login", { cookie: R });
    rec("deleted REP's cookie: /login renders (no redirect loop)", login.status === 200, `${login.status}`);
  }
  if (otherCreated && other?.id) await call("DELETE", `/api/team/${other.id}`, { cookie: A });
  const pass = results.filter((x) => x.ok).length;
  console.log(`\nREP-role checks: ${pass}/${results.length} passed`);
  if (pass !== results.length) process.exitCode = 1;
}
