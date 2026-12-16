const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { createUpstream } = require("../src/utils/upstream");
const createCache = require("../src/utils/cache");
const { Semaphore } = require("../src/utils/semaphore");
const realConfig = require("../src/config");
const scraper = require("../src/utils/scraper");

const fixture = (name) =>
	fs.readFileSync(path.join(__dirname, "fixtures", `${name}.html`), "utf8");
const HOUR = 3600 * 1000;
const MIN = 60 * 1000;
const DEFIDS = ["17115763", "16051930", "17439893", "17640250", "17593274", "6088326", "17800526"];

const votesHtml = (ids) =>
	ids
		.map(
			(id) =>
				`<div id="vote-buttons-${id}"><button aria-label="Upvote (10)"></button><button aria-label="Downvote (2)"></button></div>`
		)
		.join("");

// Fake axios + fake clock. `fail` makes every call throw; `delay` holds responses.
function setup(overrides = {}) {
	const clock = { t: 1_000_000 };
	const calls = [];
	const state = { fail: null, delay: null, inFlight: 0, maxInFlight: 0 };
	const http = {
		async get(url, opts = {}) {
			calls.push({ url, opts });
			state.inFlight++;
			state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
			try {
				if (state.delay) await state.delay;
				if (state.fail) throw state.fail;
				if (url.endsWith("/ui/votes"))
					return { status: 200, data: votesHtml(opts.params.defids.split(",")) };
				if (/term=nonexist/.test(url)) return { status: 404, data: fixture("not-found") };
				if (/term=rizz/.test(url) && !/page=/.test(url)) return { status: 200, data: fixture("define-rizz") };
				if (/browse\//.test(url)) return { status: 200, data: fixture("browse-a") };
				if (/random\.php/.test(url)) return { status: 200, data: fixture("define-rizz") };
				return { status: 200, data: fixture("define-lastpage") };
			} finally {
				state.inFlight--;
			}
		},
	};
	const upstream = createUpstream({
		http,
		now: () => clock.t,
		config: { ...realConfig, maxConcurrency: 4, maxQueue: realConfig.getMaxQueue(), ...overrides },
	});
	const scrape = scraper.createScraper(upstream);
	const pages = () => calls.filter((c) => !c.url.endsWith("/ui/votes")).length;
	const votes = () => calls.filter((c) => c.url.endsWith("/ui/votes"));
	return { clock, calls, state, upstream, scrape, pages, votes };
}

const opts = (o = {}) => ({
	term: "rizz",
	strict: "false",
	limit: "none",
	matchCase: "false",
	page: "1",
	multiPage: "false",
	...o,
});

test("cache: miss then hit", async () => {
	const t = setup();
	const c1 = {}, c2 = {};
	const r1 = await t.scrape("define.php", opts(), c1);
	const r2 = await t.scrape("define.php", opts(), c2);
	assert.strictEqual(r1.data.length, 7);
	assert.deepStrictEqual(r2.data, r1.data);
	assert.strictEqual(c1.miss, 1);
	assert.strictEqual(c2.hit, 1);
	assert.ok(!c2.miss);
	assert.strictEqual(t.pages(), 1);
	assert.strictEqual(t.votes().length, 1);
});

test("cache: keyed by UD URL so limit/matchCase share the entry", async () => {
	const t = setup();
	await t.scrape("define.php", opts(), {});
	const r = await t.scrape("define.php", opts({ limit: "2", strict: "true" }), {});
	assert.strictEqual(r.data.length, 2);
	assert.strictEqual(t.pages(), 1);
});

test("TTL: definition pages expire after 12h", async () => {
	const t = setup();
	await t.scrape("define.php", opts(), {});
	t.clock.t += 12 * HOUR - 1;
	await t.scrape("define.php", opts(), {});
	assert.strictEqual(t.pages(), 1);
	t.clock.t += 2;
	await t.scrape("define.php", opts(), {});
	assert.strictEqual(t.pages(), 2);
});

test("TTL: browse pages last 24h", async () => {
	const t = setup();
	const o = { scrapeType: "browse", character: "A", limit: "5" };
	await t.scrape("browse.php", opts(o), {});
	t.clock.t += 23 * HOUR;
	await t.scrape("browse.php", opts(o), {});
	assert.strictEqual(t.pages(), 1);
	t.clock.t += 2 * HOUR;
	await t.scrape("browse.php", opts(o), {});
	assert.strictEqual(t.pages(), 2);
});

test("TTL: not-found results last 1h and are not errors", async () => {
	const t = setup();
	const c = {};
	const r = await t.scrape("define.php", opts({ term: "nonexist" }), c);
	assert.ok(!(r instanceof Error));
	assert.strictEqual(r.found, false);
	t.clock.t += 59 * MIN;
	await t.scrape("define.php", opts({ term: "nonexist" }), {});
	assert.strictEqual(t.pages(), 1);
	t.clock.t += 2 * MIN;
	await t.scrape("define.php", opts({ term: "nonexist" }), {});
	assert.strictEqual(t.pages(), 2);
});

test("TTL: votes expire after 30 min and refetch only then", async () => {
	const t = setup();
	await t.scrape("define.php", opts(), {});
	t.clock.t += 29 * MIN;
	await t.upstream.getVotes(DEFIDS);
	assert.strictEqual(t.votes().length, 1);
	t.clock.t += 2 * MIN;
	await t.upstream.getVotes(DEFIDS);
	assert.strictEqual(t.votes().length, 2);
});

test("random is never cached", async () => {
	const t = setup();
	const c1 = {}, c2 = {};
	await t.scrape("random.php", opts({ term: undefined }), c1);
	await t.scrape("random.php", opts({ term: undefined }), c2);
	assert.strictEqual(t.pages(), 2);
	assert.ok(c1.miss && c2.miss && !c2.hit);
});

test("votes: only missing defids are requested; none if all cached", async () => {
	const t = setup();
	await t.upstream.getVotes(DEFIDS.slice(0, 3));
	assert.strictEqual(t.votes().length, 1);
	const v = await t.upstream.getVotes(DEFIDS);
	assert.strictEqual(t.votes().length, 2);
	assert.strictEqual(t.votes()[1].opts.params.defids, DEFIDS.slice(3).join(","));
	assert.strictEqual(Object.keys(v).length, DEFIDS.length);
	await t.upstream.getVotes(DEFIDS);
	assert.strictEqual(t.votes().length, 2);
});

test("stale: expired entry served when upstream fails, flagged via ctx.stale", async () => {
	const t = setup();
	const fresh = await t.scrape("define.php", opts(), {});
	t.clock.t += 13 * HOUR;
	t.state.fail = new Error("ECONNRESET");
	const c = {};
	const r = await t.scrape("define.php", opts(), c);
	assert.ok(!(r instanceof Error));
	assert.deepStrictEqual(r.data.map((d) => d.defid), fresh.data.map((d) => d.defid));
	assert.ok(c.stale > 0);
});

test("503 when upstream fails with an empty cache", async () => {
	const t = setup();
	t.state.fail = new Error("timeout of 15000ms exceeded");
	const r = await t.scrape("define.php", opts(), {});
	assert.ok(r instanceof Error);
	assert.strictEqual(r.statusCode, 503);
	assert.strictEqual(r.error, "Service Unavailable");
	assert.strictEqual(
		r.message,
		"Urban Dictionary is not responding. Please try again shortly."
	);
});

test("503 when UD answers with a bad status and nothing is cached", async () => {
	const clock = { t: 0 };
	for (const status of [500, 429, 403]) {
		const upstream = createUpstream({
			http: { get: async () => ({ status, data: "" }) },
			now: () => clock.t,
			config: { ...realConfig, maxConcurrency: 4, maxQueue: realConfig.getMaxQueue() },
		});
		const r = await scraper.createScraper(upstream)("define.php", opts(), {});
		assert.strictEqual(r.statusCode, 503, `status ${status}`);
	}
});

test("stale on bad status after expiry", async () => {
	const clock = { t: 0 };
	let bad = false;
	const upstream = createUpstream({
		http: {
			get: async (url, o) =>
				bad
					? { status: 429, data: "" }
					: url.endsWith("/ui/votes")
					? { status: 200, data: votesHtml(o.params.defids.split(",")) }
					: { status: 200, data: fixture("define-rizz") },
		},
		now: () => clock.t,
		config: { ...realConfig, maxConcurrency: 4, maxQueue: realConfig.getMaxQueue() },
	});
	const scrape = scraper.createScraper(upstream);
	await scrape("define.php", opts(), {});
	clock.t += 13 * HOUR;
	bad = true;
	const c = {};
	const r = await scrape("define.php", opts(), c);
	assert.ok(!(r instanceof Error));
	assert.ok(c.stale > 0);
});

test("coalescing: concurrent same-URL requests share one upstream call", async () => {
	const t = setup();
	let release;
	t.state.delay = new Promise((r) => (release = r));
	const ps = Array.from({ length: 10 }, () =>
		t.scrape("define.php", opts({ limit: "1" }), {})
	);
	await new Promise((r) => setTimeout(r, 20));
	release();
	const results = await Promise.all(ps);
	assert.strictEqual(t.pages(), 1);
	assert.strictEqual(t.votes().length, 1); // votes coalesced too
	assert.ok(results.every((r) => r.data.length === 1));
});

test("semaphore: never exceeds the limit; queue overflow fails fast", async () => {
	const sem = new Semaphore(4, 100);
	let active = 0, max = 0;
	const task = async () => {
		active++;
		max = Math.max(max, active);
		await new Promise((r) => setTimeout(r, 5));
		active--;
	};
	await Promise.all(Array.from({ length: 50 }, () => sem.run(task)));
	assert.strictEqual(max, 4);
	assert.strictEqual(sem.active, 0);

	let release;
	const gate = new Promise((r) => (release = r));
	const held = Array.from({ length: 4 + 100 }, () => sem.run(() => gate));
	await assert.rejects(sem.run(() => gate), { code: "QUEUE_FULL" });
	release();
	await Promise.all(held);
});

test("upstream: concurrency capped at 4 and overflow yields 503", async () => {
	const t = setup({ maxQueue: 2 });
	let release;
	t.state.delay = new Promise((r) => (release = r));
	const urls = Array.from({ length: 10 }, (_, i) => `https://x/${i}`);
	const parse = () => ({ notFound: false });
	const ps = urls.map((u) =>
		t.upstream
			.getPage(u, { parse, ttlFor: () => 1000 }, {})
			.then(() => "ok", (e) => e.statusCode)
	);
	await new Promise((r) => setTimeout(r, 20));
	assert.strictEqual(t.state.maxInFlight, 4);
	release();
	const out = await Promise.all(ps);
	assert.strictEqual(out.filter((x) => x === "ok").length, 6); // 4 active + 2 queued
	assert.strictEqual(out.filter((x) => x === 503).length, 4);
	assert.strictEqual(t.state.maxInFlight, 4);
});

test("size cap evicts least-recently-used entries", () => {
	let now = 0;
	const cache = createCache({ maxBytes: 1000, hardExpiryMs: 1e9, now: () => now });
	const big = "x".repeat(150); // ~300 bytes each (x2)
	for (let i = 0; i < 10; i++) cache.set(`k${i}`, big, 1e6);
	assert.ok(cache.bytes <= 1000);
	assert.ok(cache.size < 10);
	assert.strictEqual(cache.get("k0"), undefined);
	assert.ok(cache.get("k9"));
});

test("cache: fresh vs stale vs hard expiry", () => {
	let now = 0;
	const cache = createCache({ maxBytes: 1e6, hardExpiryMs: 100, now: () => now });
	cache.set("a", { v: 1 }, 10);
	assert.strictEqual(cache.get("a").fresh, true);
	now = 50;
	assert.strictEqual(cache.get("a").fresh, false);
	now = 100;
	assert.strictEqual(cache.get("a"), undefined);
});

test("config: default queue is 25, UD_MAX_QUEUE overrides it", () => {
	assert.strictEqual(realConfig.getMaxQueue(), 25);
	process.env.UD_MAX_QUEUE = "7";
	try {
		assert.strictEqual(realConfig.getMaxQueue(), 7);
	} finally {
		delete process.env.UD_MAX_QUEUE;
	}
});

test("upstream: default queue of 25 -> the 26th waiting page request is a 503", async () => {
	const t = setup(); // maxQueue = config default (25), concurrency 4
	let release;
	t.state.delay = new Promise((r) => (release = r));
	const parse = () => ({ notFound: false });
	const ps = Array.from({ length: 4 + 25 + 1 }, (_, i) =>
		t.upstream
			.getPage(`https://x/${i}`, { parse, ttlFor: () => 1000 }, {})
			.then(() => "ok", (e) => e.statusCode)
	);
	await new Promise((r) => setTimeout(r, 20));
	release();
	const out = await Promise.all(ps);
	assert.strictEqual(out.filter((x) => x === "ok").length, 29);
	assert.deepStrictEqual(out.filter((x) => x === 503), [503]);
});

test("semaphore: priority waiter runs before earlier normal waiters (limit 1)", async () => {
	const sem = new Semaphore(1, 100);
	const order = [];
	let release;
	const gate = new Promise((r) => (release = r));
	const first = sem.run(() => gate);
	const normal = [1, 2, 3, 4].map((n) => sem.run(async () => void order.push(`n${n}`)));
	const p1 = sem.run(async () => void order.push("p1"), { priority: true });
	const p2 = sem.run(async () => void order.push("p2"), { priority: true });
	release();
	await Promise.all([first, ...normal, p1, p2]);
	assert.deepStrictEqual(order, ["p1", "p2", "n1", "n2", "n3", "n4"]);
});

test("semaphore: priority waiters are never rejected for a full queue", async () => {
	const sem = new Semaphore(1, 2);
	let release;
	const gate = new Promise((r) => (release = r));
	const held = [sem.run(() => gate), sem.run(() => 1), sem.run(() => 2)];
	await assert.rejects(sem.run(() => 3), { code: "QUEUE_FULL" });
	held.push(sem.run(() => 4, { priority: true }));
	release();
	assert.deepStrictEqual(await Promise.all(held), [undefined, 1, 2, 4]);
});

test("upstream: votes fetch jumps ahead of queued page fetches", async () => {
	const t = setup({ maxConcurrency: 1 });
	let release;
	t.state.delay = new Promise((r) => (release = r));
	const parse = () => ({ notFound: false });
	const pages = [0, 1, 2, 3].map((i) =>
		t.upstream.getPage(`https://x/${i}`, { parse, ttlFor: () => 1000 }, {})
	);
	await new Promise((r) => setTimeout(r, 10));
	const votes = t.upstream.getVotes(["111"], {});
	await new Promise((r) => setTimeout(r, 10));
	release();
	await Promise.all([...pages, votes]);
	const order = t.calls.map((c) => (c.url.endsWith("/ui/votes") ? "votes" : c.url));
	assert.deepStrictEqual(order, ["https://x/0", "votes", "https://x/1", "https://x/2", "https://x/3"]);
});
