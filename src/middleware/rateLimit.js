const rateLimit = require("express-rate-limit");
const { getRateLimitPerMin } = require("../config");

// Per-IP limiter for /api/*. `limit` defaults to RATE_LIMIT_PER_MIN (60).
function createRateLimiter(limit = getRateLimitPerMin()) {
	return rateLimit({
		windowMs: 60 * 1000,
		limit,
		standardHeaders: "draft-7",
		legacyHeaders: false,
		handler: (req, res) => {
			const resetMs = req.rateLimit && req.rateLimit.resetTime
				? new Date(req.rateLimit.resetTime).getTime() - Date.now()
				: 60000;
			const seconds = Math.max(1, Math.ceil(resetMs / 1000));
			res.set("Retry-After", String(seconds));
			res.set("Cache-Control", "no-store");
			res.status(429).json({
				statusCode: 429,
				error: "Too Many Requests",
				message: `Rate limit exceeded: ${limit} requests per minute. Try again in ${seconds} seconds.`,
			});
		},
	});
}

module.exports = createRateLimiter;
