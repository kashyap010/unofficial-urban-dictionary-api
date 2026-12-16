const { Semaphore } = require("./semaphore");
const createCache = require("./cache");
const { parseVotes } = require("./parsers");

const BASE_URL = "https://www.urbandictionary.com";
const HEADERS = { "User-Agent": "Mozilla/5.0" };

class UpstreamError extends Error {
	constructor(cause) {
		super("Urban Dictionary is not responding. Please try again shortly.");
		this.statusCode = 503;
		this.error = "Service Unavailable";
		this.cause = cause;
		this.isUpstream = true;
	}
}

// Thrown when an IP is out of new-lookup budget and a page is not fresh in cache.
// Nothing was sent to Urban Dictionary.
class NewLookupLimitError extends Error {
	constructor(limit, retryAfter) {
		super(
			`Too many new-word lookups: ${limit} per minute. Cached words still work. Try again in ${retryAfter} seconds.`
		);
		this.statusCode = 429;
		this.error = "Too Many Requests";
		this.retryAfter = retryAfter;
		this.isLimit = true;
	}
}

// Statuses that mean "UD is unavailable / blocking us" (a 404 is a normal not-found page)
const isBadStatus = (s) => s >= 500 || s === 429 || s === 403;

// Everything that talks to Urban Dictionary: concurrency cap, parsed-page cache,
// request coalescing, stale fallback and a per-defid votes cache.
function createUpstream({ http, config, now = Date.now }) {
	const cache = createCache({
		maxBytes: config.CACHE_MAX_BYTES,
		hardExpiryMs: config.HARD_EXPIRY_MS,
		now,
	});
	const sem = new Semaphore(config.maxConcurrency, config.maxQueue);
	const inflight = new Map(); // url -> Promise<{ value, status }>
	const inflightVotes = new Map(); // defid -> Promise
	const stats = { upstreamPages: 0, upstreamVotes: 0 };

	// Runs fn inside a concurrency slot. A full queue fails fast.
	const slot = async (fn, opts) => {
		try {
			return await sem.run(fn, opts);
		} catch (e) {
			throw e.isUpstream ? e : new UpstreamError(e);
		}
	};

	async function load(url, { parse, ttlFor }) {
		const { value } = await slot(async () => {
			stats.upstreamPages++;
			const res = await http.get(url, {
				headers: HEADERS,
				validateStatus: () => true,
				timeout: config.FETCH_TIMEOUT_MS,
			});
			if (isBadStatus(res.status))
				throw new Error(`Urban Dictionary responded ${res.status}`);
			const html = typeof res.data === "string" ? res.data : "";
			// parsing happens inside the slot so only a few DOMs exist at once
			return { value: parse(html, res.status) };
		});
		return { value, ttl: ttlFor(value) };
	}

	// ctx records cache status for the X-Cache header: { hit, miss, stale }.
	// ctx.reserve(), set by the new-lookup limiter, is called before any upstream fetch; when the
	// IP is out of budget it returns { limit, retryAfter } and we throw NewLookupLimitError.
	// -> parsed result. Throws UpstreamError when UD fails and nothing is cached.
	async function getPage(url, { parse, ttlFor, cacheable = true }, ctx = {}) {
		const bump = (k) => (ctx[k] = (ctx[k] || 0) + 1);
		const cached = cacheable ? cache.get(url) : undefined;
		if (cached && cached.fresh) {
			bump("hit");
			return cached.value;
		}

		// charge the new-lookup budget at fetch time (not after the response), so a burst of
		// concurrent requests from one IP cannot overshoot it
		if (ctx.reserve) {
			const denied = ctx.reserve();
			if (denied) throw new NewLookupLimitError(denied.limit, denied.retryAfter);
		}

		const run = async () => {
			try {
				const { value, ttl } = await load(url, { parse, ttlFor });
				if (cacheable) cache.set(url, value, ttl);
				return { value, status: "miss" };
			} catch (e) {
				if (cached) return { value: cached.value, status: "stale" };
				throw e.isUpstream ? e : new UpstreamError(e);
			}
		};

		let p;
		if (!cacheable) p = run();
		else {
			p = inflight.get(url);
			if (!p) {
				p = run().finally(() => inflight.delete(url));
				inflight.set(url, p);
			}
		}
		const { value, status } = await p;
		bump(status);
		return value;
	}

	async function fetchVotesBatch(defids) {
		try {
			const out = await slot(async () => {
				stats.upstreamVotes++;
				const res = await http.get(`${BASE_URL}/ui/votes`, {
					params: { defids: defids.join(",") },
					headers: {
						...HEADERS,
						"X-Up-Version": "3",
						"X-Up-Target": `#vote-buttons-${defids[0]}`,
					},
					timeout: config.VOTES_TIMEOUT_MS,
				});
				return typeof res.data === "string" ? parseVotes(res.data) : {};
			}, { priority: true }); // the page is already fetched: don't queue behind new pages
			for (const id of Object.keys(out)) cache.set(`votes:${id}`, out[id], config.TTL.votes);
		} catch (e) {
			// votes are best-effort: callers fall back to stale entries or null
		}
	}

	// -> { [defid]: { thumbs_up, thumbs_down } } for every defid we could resolve.
	// Only defids missing from the cache are requested (one batch).
	async function getVotes(defids, ctx = {}) {
		const missing = [];
		const waits = new Set();
		for (const id of new Set(defids)) {
			const c = cache.get(`votes:${id}`);
			if (c && c.fresh) continue;
			if (inflightVotes.has(id)) waits.add(inflightVotes.get(id));
			else missing.push(id);
		}
		if (missing.length) {
			const p = fetchVotesBatch(missing).finally(() =>
				missing.forEach((id) => inflightVotes.delete(id))
			);
			missing.forEach((id) => inflightVotes.set(id, p));
			waits.add(p);
		}
		await Promise.all(waits);

		const votes = {};
		for (const id of defids) {
			const c = cache.get(`votes:${id}`);
			if (!c) continue;
			votes[id] = c.value;
			if (!c.fresh) ctx.stale = (ctx.stale || 0) + 1;
		}
		return votes;
	}

	return { getPage, getVotes, cache, semaphore: sem, stats };
}

module.exports = { createUpstream, UpstreamError, NewLookupLimitError, BASE_URL };
