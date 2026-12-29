// openclaw#192088: what config.patch answers when a change needs a Gateway restart, and whether the Gateway then restarts.
// Every case runs against the published package. "cli" = `openclaw gateway call config.patch`; "other" = a WebSocket client (id gateway-client, mode backend).
import { gateway, connect, sleep, TOKEN } from "./lib.mjs";
const rows = [];
async function patch(gw, client, label, change) {
  let hash;
  if (client === "cli") { const r = await gw.cli(["gateway", "call", "config.get", "--port", String(gw.port), "--token", TOKEN, "--json"]); const j = JSON.parse(r.stdout); hash = (j.result ?? j.payload ?? j).hash; }
  else { const c = await connect(gw.port); hash = (await c.request("config.get", {})).payload.hash; c.close(); }
  const before = gw.ready(); const params = { raw: JSON.stringify(change), baseHash: hash }; let ans, err;
  const t0 = Date.now();
  if (client === "cli") {
    const r = await gw.cli(["gateway", "call", "config.patch", "--port", String(gw.port), "--token", TOKEN, "--json", "--params", JSON.stringify(params)]);
    try { const j = JSON.parse(r.stdout); ans = j.result ?? j.payload ?? j; } catch { err = { code: `exit ${r.code}`, message: (r.stderr || r.stdout).trim().slice(0, 300) }; }
  } else { const c = await connect(gw.port); const r = await c.request("config.patch", params); if (r.ok) ans = r.payload; else err = r.error; c.close(); }
  const answered = Date.now() - t0; let down, up;
  while (Date.now() - t0 < 100000) {
    const ok = await gw.health(); const now = Date.now() - t0;
    if (!ok && down === undefined) down = now;
    if (gw.ready() > before && ok) { up = now; break; }
    if (down === undefined && gw.ready() === before && now > 45000) break;
    await sleep(100);
  }
  const restarted = gw.ready() > before;
  console.log(`--- ${label} [client: ${client}] ${JSON.stringify(change)}`);
  if (err) console.log(`answer: ERROR ${err.code}: ${err.message}`);
  else console.log(`answer: ok=${ans.ok} keys=${Object.keys(ans).join(",")}`);
  if (ans) console.log(`        requiresRestart=${ans.sentinel?.payload?.stats?.requiresRestart} restart=${ans.restart === undefined ? "absent" : JSON.stringify({ ok: ans.restart?.ok, mode: ans.restart?.mode, delayMs: ans.restart?.delayMs })} restartPending=${ans.restartPending === undefined ? "absent" : ans.restartPending}`);
  console.log(`gateway: answered after ${answered} ms; ${restarted ? `restarted by itself (stopped answering at ${down ?? "?"} ms, ready again at ${up ?? "?"} ms)` : "did not restart in 45 s"}`);
  rows.push([label, client, err ? `error ${err.code}` : "ok", ans?.sentinel?.payload?.stats?.requiresRestart ?? "-", ans ? (ans.restart === undefined ? "absent" : "present") : "-", ans ? (ans.restartPending === undefined ? "absent" : String(ans.restartPending)) : "-", restarted ? "yes" : "no"]);
  await sleep(3000);
}
const off = { gateway: { reload: { mode: "off" } } }, on = { gateway: { reload: { mode: "hybrid" } } }; const key = (n) => ({ env: { vars: { [n]: "1" } } });
const which = process.argv[2]; const gw = gateway(`cfg-${which}`, which === "cli" ? 18811 : 18821);
await gw.waitReady();
if (which === "cli") {
  await patch(gw, "cli", "0 ordinary key, hybrid (control)", key("PROBE_HOT_1"));
  await patch(gw, "cli", "1 restart-class key, hybrid", key("OTEL_PROBE_1"));
  await patch(gw, "cli", "(set reload mode off)", off);
  await patch(gw, "cli", "2 restart-class key, reload off", key("OTEL_PROBE_2"));
  await patch(gw, "cli", "3 reload back to hybrid, a change is waiting", on);
} else {
  await patch(gw, "other", "1 restart-class key, hybrid", key("OTEL_PROBE_1"));
  await patch(gw, "other", "(set reload mode off)", off);
  await patch(gw, "other", "2 restart-class key, reload off", key("OTEL_PROBE_2"));
  await patch(gw, "cli", "(restart-class key saved by the CLI, reload off)", key("OTEL_PROBE_3"));
  await patch(gw, "other", "3 reload back to hybrid, a change is waiting", on);
}
console.log("\n| Case | Client | Answer | requiresRestart | restart | restartPending | Gateway restarts itself |\n|---|---|---|---|---|---|---|");
for (const r of rows) console.log(`| ${r.join(" | ")} |`);
console.log("\nGateway log, reload and restart lines:");
console.log(gw.text().split("\n").filter((l) => /\[reload\]|restart mode|restarting gateway|\[gateway\] ready/.test(l)).map((l) => l.replace(/^[0-9T:.+-]+ /, "").slice(0, 220)).join("\n"));
gw.stop(); await sleep(1500); process.exit(0);
