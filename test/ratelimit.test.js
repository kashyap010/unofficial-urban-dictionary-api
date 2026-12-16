const { test, before, after } = require("node:test");
const assert = require("node:assert");

// Stub the scraper; it reports cache status through ctx like the real one.
const scraperPath = require.resolve("../src/utils/scraper");
let mode = "miss";
require.cache[scraperPath] = {
	id: scraperPath,
	filename: scraperPath,
	loaded: true,
	exports: async (path, opts, ctx) => {
		if (mode === "error") {
			const e = new Error("Urban Dictionary is not responding. Please try again shortly.");
			e.statusCode = 503;
			e.error = "Service Unavailable";
			return e;
		}
		if (mode === "empty") {
			ctx.miss = 1;
			return { found: false, data: [], params: {} };
		}
		if (mode === "hit") ctx.hit = 2;
		else if (mode === "stale") (ctx.hit = 1), (ctx.stale = 1);
		else (ctx.hit = 1), (ctx.miss = 1);
		return { found: true, data: ["w"], totalPages: 1, params: {} };
	},
};

const express = require("express");
const setupRoutes = require("../src/routes");

const servers = [];
async function start(limit) {
	const app = express();
	setupRoutes(app, { rateLimitPerMin: limit });
	app.get("/health", (req, res) => res.send("OK"));
	const server = await new Promise((r) => {
		const s = app.listen(0, () => r(s));
	});
	servers.push(server);
	return `http://127.0.0.1:${server.address().port}`;
}
let base;
before(async () => {
	base = await start(1000);
});
after(() => {
	for (const s of servers) {
		s.closeAllConnections();
		s.close();
	}
});

test("X-Cache and Cache-Control: MISS, HIT, STALE", async () => {
	mode = "miss";
	let res = await fetch(`${base}/api/search?term=a`);
	assert.strictEqual(res.headers.get("x-cache"), "MISS");
	assert.strictEqual(res.headers.get("cache-control"), "public, max-age=300");
	mode = "hit";
	res = await fetch(`${base}/api/search?term=a`);
	assert.strictEqual(res.headers.get("x-cache"), "HIT");
	assert.strictEqual(res.headers.get("cache-control"), "public, max-age=300");
	assert.strictEqual((await res.json()).stale, undefined);
	mode = "stale";
	res = await fetch(`${base}/api/search?term=a`);
	assert.strictEqual(res.headers.get("x-cache"), "STALE");
	assert.strictEqual(res.headers.get("cache-control"), "no-store");
	assert.strictEqual((await res.json()).stale, true);
});

test("Cache-Control: not-found is cacheable, errors and random are not", async () => {
	mode = "empty";
	let res = await fetch(`${base}/api/search?term=zzz`);
	assert.strictEqual(res.status, 404);
	assert.strictEqual(res.headers.get("cache-control"), "public, max-age=300");
	mode = "miss";
	res = await fetch(`${base}/api/random`);
	assert.strictEqual(res.status, 200);
	assert.strictEqual(res.headers.get("cache-control"), "no-store");
	res = await fetch(`${base}/api/search?term=a&limit=-1`);
	assert.strictEqual(res.status, 400);
	assert.strictEqual(res.headers.get("cache-control"), "no-store");
});

test("503 JSON when upstream is down", async () => {
	mode = "error";
	const res = await fetch(`${base}/api/search?term=a`);
	assert.strictEqual(res.status, 503);
	assert.strictEqual(res.headers.get("cache-control"), "no-store");
	assert.deepStrictEqual(await res.json(), {
		statusCode: 503,
		error: "Service Unavailable",
		message: "Urban Dictionary is not responding. Please try again shortly.",
	});
});

test("multiPage: 1-10 ok, 1-11 is 400, 5-14 ok, 5-15 is 400", async () => {
	mode = "miss";
	assert.strictEqual((await fetch(`${base}/api/search?term=a&multiPage=1-10`)).status, 200);
	const res = await fetch(`${base}/api/search?term=a&multiPage=1-11`);
	assert.strictEqual(res.status, 400);
	assert.match((await res.json()).message, /at most 10 pages/);
	assert.strictEqual((await fetch(`${base}/api/search?term=a&multiPage=5-14`)).status, 200);
	assert.strictEqual((await fetch(`${base}/api/search?term=a&multiPage=5-15`)).status, 400);
});

test("429 after the limit, with RateLimit headers; /health never limited", async () => {
	mode = "miss";
	const base = await start(5);
	let res, saw429 = false;
	for (let i = 0; i < 10; i++) {
		res = await fetch(`${base}/api/search?term=a`);
		assert.ok(res.headers.get("ratelimit"), "RateLimit header present");
		assert.ok(res.headers.get("ratelimit-policy"));
		assert.strictEqual(res.headers.get("x-ratelimit-limit"), null);
		if (res.status === 429) {
			saw429 = true;
			break;
		}
	}
	assert.ok(saw429);
	const body = await res.json();
	assert.strictEqual(body.statusCode, 429);
	assert.strictEqual(body.error, "Too Many Requests");
	assert.match(
		body.message,
		/^Rate limit exceeded: 5 requests per minute\. Try again in \d+ seconds\.$/
	);
	assert.ok(Number(res.headers.get("retry-after")) >= 1);

	for (let i = 0; i < 20; i++)
		assert.strictEqual((await fetch(`${base}/health`)).status, 200);
	assert.strictEqual((await fetch(`${base}/sitemap.xml`)).status, 200);
	assert.strictEqual((await fetch(`${base}/`)).status, 200);
	assert.strictEqual((await fetch(`${base}/api/search?term=a`)).status, 429);
});
