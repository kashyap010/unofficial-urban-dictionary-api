const { test, before, after } = require("node:test");
const assert = require("node:assert");

// Stub the scraper so no test touches the network.
const scraperPath = require.resolve("../src/utils/scraper");
let lastCall = null;
require.cache[scraperPath] = {
	id: scraperPath,
	filename: scraperPath,
	loaded: true,
	exports: async (path, opts) => {
		lastCall = { path, opts };
		return { found: true, data: ["word"], totalPages: 1, params: {} };
	},
};

const express = require("express");
const setupRoutes = require("../src/routes");

let server, base;
before(async () => {
	const app = express();
	setupRoutes(app);
	await new Promise((resolve) => {
		server = app.listen(0, resolve);
	});
	base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
	server.closeAllConnections();
	server.close();
});

const get = async (url) => {
	lastCall = null;
	const res = await fetch(base + url);
	return { status: res.status, body: await res.json() };
};

test("/api/date returns 410 Gone while archived", async () => {
	const { status, body } = await get("/api/date?date=2020-01-01");
	assert.strictEqual(status, 410);
	assert.strictEqual(body.statusCode, 410);
	assert.strictEqual(body.error, "Gone");
	assert.match(body.message, /removed browsing by date/);
	assert.strictEqual(lastCall, null);
});

test("/api/browse?character=new returns 410 Gone while archived", async () => {
	const { status, body } = await get("/api/browse?character=new");
	assert.strictEqual(status, 410);
	assert.strictEqual(body.error, "Gone");
	assert.strictEqual(lastCall, null);
});

test("/api/browse 400s: both, neither, invalid", async () => {
	assert.strictEqual((await get("/api/browse?character=A&tag=food")).status, 400);
	assert.strictEqual((await get("/api/browse")).status, 400);
	assert.strictEqual((await get("/api/browse?tag=nope")).status, 400);
	assert.strictEqual((await get("/api/browse?character=AB")).status, 400);
});

test("/api/browse character is case-insensitive and * is supported", async () => {
	assert.strictEqual((await get("/api/browse?character=a")).status, 200);
	assert.strictEqual(lastCall.opts.character, "A");
	assert.strictEqual((await get("/api/browse?character=*")).status, 200);
	assert.strictEqual(lastCall.opts.character, "*");
});

test("/api/browse tag resolves display names", async () => {
	const { status } = await get("/api/browse?tag=bodily%20functions");
	assert.strictEqual(status, 200);
	assert.strictEqual(lastCall.opts.tag.slug, "body-adult-content");
	assert.strictEqual(lastCall.opts.character, undefined);
});

test("homepage renders with archived markers", async () => {
	const res = await fetch(base + "/");
	assert.strictEqual(res.status, 200);
	assert.match(await res.text(), /Removed by Urban Dictionary/);
});
