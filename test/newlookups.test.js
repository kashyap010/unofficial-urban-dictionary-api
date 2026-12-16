const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const fixture = (name) =>
	fs.readFileSync(path.join(__dirname, "fixtures", `${name}.html`), "utf8");

// Real scraper + upstream + cache over a fake HTTP client (no network).
const realConfig = require("../src/config");
const { createUpstream } = require("../src/utils/upstream");
const clock = { t: 1_000_000 };
const calls = [];
const http = {
	async get(url, opts = {}) {
		calls.push(url);
		if (url.endsWith("/ui/votes")) return { status: 200, data: "" };
		if (/random\.php/.test(url)) return { status: 200, data: fixture("define-rizz") };
		const term = new URL(url).searchParams.get("term");
		const html = fixture("define-rizz").replace(/Rizz/g, term).replace(/rizz/g, term);
		return { status: 200, data: html };
	},
};
const upstream = createUpstream({
	http,
	now: () => clock.t,
	config: { ...realConfig, maxConcurrency: 4, maxQueue: realConfig.getMaxQueue() },
});
const scraper = require("../src/utils/scraper");
const real = scraper.createScraper(upstream);
const scraperPath = require.resolve("../src/utils/scraper");
require.cache[scraperPath] = { id: scraperPath, filename: scraperPath, loaded: true, exports: real };

const express = require("express");
const setupRoutes = require("../src/routes");

const servers = [];
let base;
before(async () => {
	const app = express();
	app.set("trust proxy", 1);
	setupRoutes(app, {
		rateLimitPerMin: 1000,
		newLookups: { limit: 20, windowMs: 60_000, now: () => clock.t },
	});
	const server = await new Promise((r) => {
		const s = app.listen(0, () => r(s));
	});
	servers.push(server);
	base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
	for (const s of servers) (s.closeAllConnections(), s.close());
});

// X-Forwarded-For selects the "client IP" (trust proxy = 1)
const get = (url, ip = "1.1.1.1") =>
	fetch(base + url, { headers: { "X-Forwarded-For": ip } });
const pageCalls = () => calls.filter((u) => !u.endsWith("/ui/votes")).length;

test("20 new words ok, 21st new word is 429 without hitting UD", async () => {
	for (let i = 1; i <= 20; i++) {
		const res = await get(`/api/search?term=wordA${i}`, "10.0.0.1");
		assert.strictEqual(res.status, 200, `lookup ${i}`);
		assert.strictEqual(res.headers.get("x-cache"), "MISS");
	}
	const before = pageCalls();
	const res = await get("/api/search?term=wordA21", "10.0.0.1");
	assert.strictEqual(res.status, 429);
	assert.strictEqual(res.headers.get("cache-control"), "no-store");
	assert.ok(Number(res.headers.get("retry-after")) >= 1);
	const body = await res.json();
	assert.strictEqual(body.statusCode, 429);
	assert.strictEqual(body.error, "Too Many Requests");
	assert.match(
		body.message,
		/^Too many new-word lookups: 20 per minute\. Cached words still work\. Try again in \d+ seconds\.$/
	);
	assert.strictEqual(pageCalls(), before, "no upstream call");
});

test("over budget: cached words still 200, random and other uncached are 429", async () => {
	const ip = "10.0.0.2";
	for (let i = 1; i <= 20; i++) await get(`/api/search?term=wordB${i}`, ip);
	const before = pageCalls();
	const cached = await get("/api/search?term=wordB3", ip);
	assert.strictEqual(cached.status, 200);
	assert.strictEqual(cached.headers.get("x-cache"), "HIT");
	assert.strictEqual((await get("/api/random", ip)).status, 429);
	assert.strictEqual((await get("/api/author?author=nobody", ip)).status, 429);
	assert.strictEqual((await get("/api/browse?character=A", ip)).status, 429);
	assert.strictEqual(pageCalls(), before);
});

test("cached requests do not consume the budget", async () => {
	const ip = "10.0.0.3";
	await get("/api/search?term=wordC", ip); // 1 used
	for (let i = 0; i < 30; i++) assert.strictEqual((await get("/api/search?term=wordC", ip)).status, 200);
	for (let i = 1; i <= 19; i++) assert.strictEqual((await get(`/api/search?term=wordC${i}`, ip)).status, 200);
	assert.strictEqual((await get("/api/search?term=wordCx", ip)).status, 429);
});

test("different IPs have independent budgets", async () => {
	for (let i = 1; i <= 20; i++) await get(`/api/search?term=wordD${i}`, "10.0.0.4");
	assert.strictEqual((await get("/api/search?term=wordD21", "10.0.0.4")).status, 429);
	assert.strictEqual((await get("/api/search?term=wordD21", "10.0.0.5")).status, 200);
});

test("budget resets after the window", async () => {
	const ip = "10.0.0.6";
	for (let i = 1; i <= 20; i++) await get(`/api/search?term=wordE${i}`, ip);
	assert.strictEqual((await get("/api/search?term=wordE21", ip)).status, 429);
	clock.t += 61_000;
	assert.strictEqual((await get("/api/search?term=wordE21", ip)).status, 200);
});

test("random counts as a new lookup", async () => {
	const ip = "10.0.0.7";
	for (let i = 0; i < 20; i++) assert.strictEqual((await get("/api/random", ip)).status, 200);
	assert.strictEqual((await get("/api/random", ip)).status, 429);
});

test("limiter map stays bounded and prunes expired entries", async () => {
	let t = 0;
	const limiter = require("../src/middleware/newLookupLimit")({
		limit: 1, windowMs: 1000, now: () => t, maxTracked: 5,
	});
	const run = (ip) =>
		new Promise((resolve) => {
			const req = { ip };
			limiter(req, {}, () => {
				req.lookupCtx.reserve(); // what upstream does before a UD fetch
				resolve(req.lookupCtx);
			});
		});
	for (let i = 0; i < 50; i++) await run(`ip${i}`);
	assert.ok(limiter.windows.size <= 5);
	t = 5000;
	await run("fresh");
	assert.strictEqual(limiter.windows.size, 1); // expired ones swept on insert
});

test("concurrent burst from one IP cannot overshoot the budget", () => {
	const limiter = require("../src/middleware/newLookupLimit")({ limit: 20, windowMs: 60000 });
	const ctxs = [];
	for (let i = 0; i < 60; i++) {
		const req = { ip: "10.9.9.9" };
		limiter(req, {}, () => ctxs.push(req.lookupCtx));
	}
	// all 60 are in flight before any finishes; each reserves right before its UD fetch
	const allowed = ctxs.filter((c) => c.reserve() === null).length;
	assert.strictEqual(allowed, 20);
	assert.strictEqual(ctxs[0].reserve(), null); // second call in the same request is free
});
