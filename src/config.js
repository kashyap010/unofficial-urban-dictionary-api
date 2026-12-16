// Urban Dictionary removed browsing by date (yesterday.php now 404s).
// The date code paths are kept so they can be re-enabled if UD brings them back.
const UD_DATE_PAGES_AVAILABLE = false;

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

function intFromEnv(name, fallback) {
	const n = parseInt(process.env[name], 10);
	return Number.isFinite(n) && n > 0 ? n : fallback;
}

module.exports = {
	UD_DATE_PAGES_AVAILABLE,

	// API rate limit (per IP, per minute, /api/* only). Read lazily so tests can override.
	getRateLimitPerMin: () => intFromEnv("RATE_LIMIT_PER_MIN", 60),
	// Requests per minute per IP that may need an upstream fetch (cache miss). Over
	// it, only fully cached requests are served. Counts inside the all-requests limit.
	getNewLookupsPerMin: () => intFromEnv("NEW_LOOKUPS_PER_MIN", 20),
	// Max pages one request may span (multiPage=a-b)
	MAX_PAGES_PER_REQUEST: 10,

	// Upstream (Urban Dictionary) protection
	getMaxConcurrency: () => intFromEnv("UD_MAX_CONCURRENCY", 4),
	// Waiting requests beyond this get a 503. Small on purpose: at 0.1 CPU the last
	// in line of a long queue would wait over a minute.
	getMaxQueue: () => intFromEnv("UD_MAX_QUEUE", 25),
	FETCH_TIMEOUT_MS: 15000,
	VOTES_TIMEOUT_MS: 10000,

	// In-memory cache
	CACHE_MAX_BYTES: 50 * 1024 * 1024,
	TTL: {
		definition: 12 * HOUR, // search / author pages
		browse: 24 * HOUR,
		notFound: 1 * HOUR,
		votes: 30 * MIN,
	},
	HARD_EXPIRY_MS: 7 * 24 * HOUR, // stale entries are kept this long as a fallback
};
