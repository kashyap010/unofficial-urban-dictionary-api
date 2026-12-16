const { getNewLookupsPerMin } = require("../config");

const MAX_TRACKED_IPS = 10000;

// Per-IP budget of "new-word lookups": requests that needed at least one upstream
// fetch (any cache miss, including requests that piggy-backed on another request's
// in-flight fetch, and /api/random which is never cached). Fixed window per IP,
// started by the IP's first counted lookup.
//
// ctx.reserve() is called by the upstream layer right before it would fetch from UD.
// It charges the IP's budget once per request (at fetch time, so concurrent bursts
// can't overshoot) or, when the budget is used up, returns { limit, retryAfter } and
// the request becomes a 429 that never reaches Urban Dictionary. Fully cached
// requests never call it, so they are free.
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
		ctx.reserve = () => {
			if (ctx.reserved) return null; // one charge per request
			const w = current(ip);
			if (w && w.count >= limit)
				return { limit, retryAfter: Math.max(1, Math.ceil((w.start + windowMs - now()) / 1000)) };
			charge(ip);
			ctx.reserved = true;
			return null;
		};
		next();
	};
	middleware.windows = windows; // exposed for tests
	return middleware;
}

module.exports = createNewLookupLimiter;
