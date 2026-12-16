const { LRUCache } = require("lru-cache");

// Size-capped LRU with soft (fresh) and hard (stale-usable) expiry.
// The clock is injected so tests can fake time. Values must be JSON-serialisable
// and must not be mutated after being stored.
function createCache({ maxBytes, hardExpiryMs, now = Date.now }) {
	const lru = new LRUCache({
		maxSize: maxBytes,
		sizeCalculation: (entry) => Math.max(1, JSON.stringify(entry.value).length * 2),
	});

	return {
		// -> { value, fresh } | undefined (undefined once past the hard expiry)
		get(key) {
			const entry = lru.get(key);
			if (!entry) return undefined;
			const t = now();
			if (t >= entry.hardUntil) {
				lru.delete(key);
				return undefined;
			}
			return { value: entry.value, fresh: t < entry.freshUntil };
		},
		set(key, value, ttlMs) {
			const t = now();
			lru.set(key, { value, freshUntil: t + ttlMs, hardUntil: t + hardExpiryMs });
		},
		get size() {
			return lru.size;
		},
		get bytes() {
			return lru.calculatedSize;
		},
	};
}

module.exports = createCache;
