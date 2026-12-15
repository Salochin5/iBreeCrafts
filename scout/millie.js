// Start Millie on this computer: npm run scout
// She reads the same .env as the store (SCOUT_WEBHOOK_URL, SCOUT_WEBHOOK_SECRET,
// SCOUT_API_KEY) and listens on the port and path in SCOUT_WEBHOOK_URL.
import "dotenv/config";
import http from "node:http";
import { createMillie } from "./server.js";

const { SCOUT_WEBHOOK_URL, SCOUT_WEBHOOK_SECRET, SCOUT_API_KEY, SCOUT_NAME } = process.env;
const name = SCOUT_NAME || "Millie";

if (!SCOUT_WEBHOOK_URL || !SCOUT_WEBHOOK_SECRET || !SCOUT_API_KEY) {
 console.log(`${name} is off: set SCOUT_WEBHOOK_URL, SCOUT_WEBHOOK_SECRET and SCOUT_API_KEY in .env to turn her on.`);
 process.exit(0);
}

let where;
try {
 where = new URL(SCOUT_WEBHOOK_URL);
} catch {
 console.error(`${name}: SCOUT_WEBHOOK_URL isn't a web address, e.g. http://localhost:8787/requests`);
 process.exit(1);
}
if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(where.host.replace(/:\d+$/, ""))) {
 console.log(`${name}: SCOUT_WEBHOOK_URL points at ${where.hostname}; she still listens on this computer only.`);
}
const port = Number(where.port || (where.protocol === "https:" ? 443 : 80));
if (SCOUT_WEBHOOK_SECRET.length < 16 || SCOUT_API_KEY.length < 16) {
 console.error(`${name}: make SCOUT_WEBHOOK_SECRET and SCOUT_API_KEY at least 16 characters (openssl rand -hex 24).`);
 process.exit(1);
}

const { server } = createMillie({
 secret: SCOUT_WEBHOOK_SECRET,
 apiKey: SCOUT_API_KEY,
 path: where.pathname || "/requests",
 name,
});
// This computer only: both the IPv4 and IPv6 names for it, since "localhost"
// can mean either.
server.on("error", (e) => {
 console.error(`${name} couldn't start: ${e.message}`);
 process.exit(1);
});
server.listen(port, "127.0.0.1", () => {
 console.log(`${name} is listening on http://localhost:${port}${where.pathname} for new requests.`);
});
const v6 = http.createServer(server.listeners("request")[0]);
v6.on("error", () => {});
v6.listen(port, "::1");
