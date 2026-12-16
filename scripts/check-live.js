// Hits the REAL Urban Dictionary through our scraper to detect markup changes.
// Usage: npm run check:live
const scraper = require("../src/utils/scraper");
const { resolveTag } = require("../src/utils/browseTargets");

const base = {
	strict: "false",
	limit: "none",
	matchCase: "false",
	page: "1",
	multiPage: "false",
};
const results = [];
let sampleAuthor = null;

async function check(name, fn) {
	try {
		const detail = await fn();
		results.push({ name, ok: true, detail: detail || "" });
	} catch (e) {
		results.push({ name, ok: false, detail: e.message });
	}
}

function assert(cond, msg) {
	if (!cond) throw new Error(msg);
}

async function run(path, opts) {
	const res = await scraper(path, { ...base, ...opts });
	if (res instanceof Error) throw res;
	return res;
}

function assertDefs(res, minVotes = 0.5) {
	assert(res.data.length > 0, "no definitions");
	for (const d of res.data) {
		for (const f of ["word", "meaning", "contributor", "date"])
			assert(typeof d[f] === "string" && d[f].length > 0, `empty ${f}`);
		assert(!/\xa0/.test(d.word), "word contains nbsp junk");
	}
	const numeric = res.data.filter(
		(d) => typeof d.thumbs_up === "number" && typeof d.thumbs_down === "number"
	).length;
	assert(
		numeric / res.data.length >= minVotes,
		`votes numeric for only ${numeric}/${res.data.length}`
	);
	return `${res.data.length} defs, votes ${numeric}/${res.data.length}`;
}

(async () => {
	await check("search: common term", async () => {
		const res = await run("define.php", { term: "rizz" });
		assert(res.found === true, "found is not true");
		sampleAuthor = res.data[0].contributor;
		return assertDefs(res);
	});
	await check("cache: repeat search is a HIT in < 50 ms", async () => {
		const opts = { ...base, term: "rizz" };
		const first = await scraper("define.php", opts, {}); // warms the cache
		if (first instanceof Error) throw first;
		const ctx = {};
		const t0 = process.hrtime.bigint();
		const second = await scraper("define.php", opts, ctx);
		const ms = Number(process.hrtime.bigint() - t0) / 1e6;
		if (second instanceof Error) throw second;
		assert(ctx.hit >= 1 && !ctx.miss && !ctx.stale, `not a cache HIT: ${JSON.stringify(ctx)}`);
		assert(ms < 50, `took ${ms.toFixed(1)} ms`);
		return `HIT in ${ms.toFixed(1)} ms`;
	});
	await check("search: not found term", async () => {
		const res = await run("define.php", { term: "asdfqwerzxcvnonexist" });
		assert(res.found === false, "found is not false");
		assert(res.data.length === 0, "data not empty");
	});
	await check("random", async () => {
		const res = await run("random.php");
		assert(res.found === true, "found is not true");
		return assertDefs(res, 0);
	});
	await check("author", async () => {
		assert(sampleAuthor, "no author from search");
		const res = await run("author.php", {
			scrapeType: "author",
			author: sampleAuthor,
		});
		assert(res.found === true, `no definitions for author ${sampleAuthor}`);
		assert(
			res.data.every((d) => d.contributor === sampleAuthor),
			"definition by a different contributor"
		);
		return assertDefs(res);
	});
	await check("browse: letter A", async () => {
		const res = await run("browse.php", { scrapeType: "browse", character: "A" });
		assert(res.found && res.data.length >= 100, `only ${res.data.length} words`);
		assert(res.totalPages > 100, `totalPages ${res.totalPages}`);
		return `${res.data.length} words, ${res.totalPages} pages`;
	});
	await check("browse: *", async () => {
		const res = await run("browse.php", { scrapeType: "browse", character: "*" });
		assert(res.found && res.data.length >= 100, `only ${res.data.length} words`);
		return `${res.data.length} words, ${res.totalPages} pages`;
	});
	await check("browse: tag", async () => {
		const res = await run("browse.php", {
			scrapeType: "browse",
			tag: resolveTag("Animals"),
		});
		assert(res.found && res.data.length >= 100, `only ${res.data.length} words`);
		return `${res.data.length} words, ${res.totalPages} pages`;
	});
	await check("browse: letter A page 2", async () => {
		const p1 = await run("browse.php", { scrapeType: "browse", character: "A", limit: "5" });
		const p2 = await run("browse.php", {
			scrapeType: "browse",
			character: "A",
			page: "2",
		});
		assert(p2.found && p2.data.length >= 100, `only ${p2.data.length} words`);
		assert(p1.data[0] !== p2.data[0], "page 2 equals page 1");
		return `${p2.data.length} words`;
	});

	const width = Math.max(...results.map((r) => r.name.length));
	console.log("");
	for (const r of results)
		console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(width)}  ${r.detail}`);
	const failed = results.filter((r) => !r.ok).length;
	console.log(`\n${results.length - failed}/${results.length} passed`);
	process.exit(failed ? 1 : 0);
})();
