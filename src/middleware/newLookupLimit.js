const { getNewLookupsPerMin } = require("../config");

const MAX_TRACKED_IPS = 10000;

// Per-IP budget of "new-word lookups": requests that needed at least one upstream
// fetch (any cache miss, including requests that piggy-backed on another request's
// in-flight fetch, and /api/random which is never cached). Fixed window per IP,
// started by the IP's first counted lookup.
//
// While an IP has used its budget, ctx.cacheOnly makes the scraper serve only pages
// that are fresh in cache; anything else is a 429 that never reaches Urban Dictionary.
// The budget is charged after the response, from ctx, so cached requests are free.
function createNewLookupLimiter({
	limit = getNewLookupsPerMin(),
	windowMs = 60 * 1000,
	now = Date.now,
	maxTracked = MAX_TRACKED_IPS,
} = {}) {
	const windows = new Map(); // ip -> { start, count }

	const sweep = () => {
		const t = now();
		for (const [ip, w] of windows) if (t - w.start >= windowMs) windows.delete(ip);
	};
	const timer = setInterval(sweep, windowMs);
	timer.unref();

	const current = (ip) => {
		const w = windows.get(ip);
		if (!w) return undefined;
		if (now() - w.start >= windowMs) {
			windows.delete(ip); // prune on access
			return undefined;
		}
		return w;
	};

	const charge = (ip) => {
		const w = current(ip);
		if (w) return void w.count++;
		if (windows.size >= maxTracked) {
			sweep();
			if (windows.size >= maxTracked) windows.delete(windows.keys().next().value); // oldest
		}
		windows.set(ip, { start: now(), count: 1 });
	};

	const middleware = (req, res, next) => {
		const ip = req.ip;
		const ctx = (req.lookupCtx = {});
		const w = current(ip);
		if (w && w.count >= limit) {
			ctx.cacheOnly = true;
			ctx.newLookupLimit = limit;
			ctx.retryAfter = Math.max(1, Math.ceil((w.start + windowMs - now()) / 1000));
		}
		res.on("finish", () => {
			if (!ctx.cacheOnly && (ctx.miss > 0 || ctx.stale > 0)) charge(ip);
		});
		next();
	};
	middleware.windows = windows; // exposed for tests
	return middleware;
}

module.exports = createNewLookupLimiter;
