// openclaw#204633: a gateway-relay Talk session whose provider answers with an error. Prints what the client gets and what the Gateway logs.
import { createRequire } from "node:module"; import { gateway, connect, sleep, OC } from "./lib.mjs";
const { WebSocketServer } = createRequire(OC)("ws"); const FP = 18990; let scenario;
const server = new WebSocketServer({ host: "127.0.0.1", port: FP });
server.on("connection", (s) => { const send = (e) => { console.log(`  stand-in -> ${e.type}${e.error ? ` (${e.error.type}/${e.error.code})` : ""}`); s.send(JSON.stringify(e)); };
  send({ type: "session.created", session: { id: "sess_fixture" } });
  s.on("message", (raw) => { const e = JSON.parse(String(raw)); if (e.type !== "session.update") return;
    const fail = (error) => { send({ type: "error", event_id: "event_fixture", error }); setTimeout(() => s.close(1000), 150); };
    if (scenario === "connect") return fail({ type: "invalid_request_error", code: "model_not_found", message: "The model `fixture-private-route` does not exist or you do not have access to it." });
    send({ type: "session.updated", session: e.session ?? {} });
    setTimeout(() => fail({ type: "service_unavailable_error", code: "usage_check_failed", message: "Unable to verify usage availability for the caller who said: fixture transcript text." }), 400); }); });
const talk = (providers) => ({ talk: { realtime: { provider: "openai", mode: "realtime", transport: "gateway-relay", brain: "agent-consult", model: "gpt-realtime-2.1", providers: { openai: providers } } } });
async function run(name, port, providers, scenarios) {
  const gw = gateway(name, port, talk(providers)); await gw.waitReady();
  for (scenario of scenarios) {
    const mark = gw.text().length; console.log(`--- ${name}, scenario: ${scenario}`);
    const c = await connect(port, { scopes: ["operator.read", "operator.talk"], onEvent: (f) => { if (f.event !== "talk.event") return; const { type, code, message, phase, provider, reason } = f.payload; console.log(`  client <- talk.event ${JSON.stringify({ type, code, message, phase, provider, reason })}`); } });
    const r = await c.request("talk.session.create", { mode: "realtime", transport: "gateway-relay", brain: "agent-consult" });
    console.log(`  client: talk.session.create ${r.ok ? `ok transport=${r.payload.transport}` : JSON.stringify(r.error)}`);
    await sleep(5000); c.close();
    const lines = gw.text().slice(mark).split("\n").filter((l) => /talk relay|realtime|openai|usage_check|model_not_found|invalid_api_key|fixture/i.test(l)).map((l) => "    " + l.replace(/^[0-9T:.+-]+ /, "").slice(0, 260));
    console.log("  Gateway log lines about it:\n" + (lines.join("\n") || "    (none)"));
  }
  console.log(`== private text or key in the whole Gateway log: ${(gw.text().match(/fixture-private-route|fixture transcript text|proof-fake-realtime-key/g) ?? []).length} time(s)`);
  gw.stop(); await sleep(1500);
}
await run("standin", 18830, { apiKey: "fixture-key", baseUrl: `ws://127.0.0.1:${FP}/v1/realtime` }, ["connect", "stream"]);
await run("real-openai-fake-key", 18831, { apiKey: "proof-fake-realtime-key" }, ["rejected key"]);
process.exit(0);
