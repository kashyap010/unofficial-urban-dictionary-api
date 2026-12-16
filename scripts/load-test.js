// Simple load test using the global fetch. No dependencies.
// Usage: npm run load-test -- http://localhost:8080 [--concurrency 10] [--duration 20] [--uncached 30] [--i-know]
// Phase A (cached): repeats a small set of popular terms for --duration seconds.
// Phase B (uncached): up to --uncached unique random terms (each hits the REAL Urban Dictionary).
const args = process.argv.slice(2);
const flag = (name, def) => {
	const i = args.indexOf(`--${name}`);
	return i >= 0 ? args[i + 1] : def;
};
const baseUrl = (args.find((a) => /^https?:\/\//.test(a)) || "http://localhost:8080").replace(/\/$/, "");
const concurrency = parseInt(flag("concurrency", "10"), 10);
const duration = parseInt(flag("duration", "20"), 10);
const uncachedMax = Math.min(parseInt(flag("uncached", "30"), 10), 100);

const host = new URL(baseUrl).hostname;
const isLocal = host === "localhost" || host === "127.0.0.1";
if (!isLocal && !args.includes("--i-know")) {
	console.error(
		`Refusing to load test ${host}: only localhost/127.0.0.1 is allowed (this includes ` +
			`unofficialurbandictionaryapi.com and *.onrender.com). Pass --i-know to override.`
	);
	process.exit(1);
}

const POPULAR = ["rizz", "gyatt", "ratio", "sus", "based", "cap", "simp", "yeet", "slay", "vibe"];

function pct(sorted, p) {
	if (!sorted.length) return 0;
	return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

async function phase(name, nextUrl, stopAt) {
	const latencies = [];
	const codes = {};
	const cache = {};
	let started = 0;
	const t0 = Date.now();
	async function worker() {
		for (;;) {
			const url = nextUrl(stopAt);
			if (!url) return;
			started++;
			const s = performance.now();
			let code;
			try {
				const res = await fetch(baseUrl + url);
				await res.arrayBuffer();
				code = res.status;
				const xc = res.headers.get("x-cache");
				if (xc) cache[xc] = (cache[xc] || 0) + 1;
			} catch (e) {
				code = "ERR";
			}
			latencies.push(performance.now() - s);
			codes[code] = (codes[code] || 0) + 1;
		}
	}
	await Promise.all(Array.from({ length: concurrency }, worker));
	const secs = (Date.now() - t0) / 1000;
	latencies.sort((a, b) => a - b);
	console.log(`\n== ${name} ==`);
	console.log(`requests: ${latencies.length} in ${secs.toFixed(1)} s  (${(latencies.length / secs).toFixed(1)} req/s)`);
	console.log(`latency p50 ${pct(latencies, 50).toFixed(1)} ms, p95 ${pct(latencies, 95).toFixed(1)} ms`);
	console.log(`status codes: ${JSON.stringify(codes)}`);
	console.log(`X-Cache: ${JSON.stringify(cache)}`);
}

(async () => {
	console.log(`Load test -> ${baseUrl}  concurrency=${concurrency} duration=${duration}s`);
	// warm each popular term once so phase A measures the cache, not UD
	for (const t of POPULAR) await fetch(`${baseUrl}/api/search?term=${t}&limit=3`).then((r) => r.arrayBuffer());

	let i = 0;
	await phase("A: cached (popular terms)", (stopAt) =>
		Date.now() < stopAt ? `/api/search?term=${POPULAR[i++ % POPULAR.length]}&limit=3` : null,
		Date.now() + duration * 1000
	);

	const run = Date.now().toString(36);
	let n = 0;
	await phase("B: uncached (unique terms, hits real UD)", () =>
		n < uncachedMax ? `/api/search?term=loadtest${run}x${n++}&limit=3` : null
	);
})();
