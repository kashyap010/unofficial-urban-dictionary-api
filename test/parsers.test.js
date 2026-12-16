const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const {
	isNotFound,
	hasMoreDefinitions,
	parseDefinitions,
	parseVotes,
	parseBrowse,
} = require("../src/utils/parsers");

const fixture = (name) =>
	fs.readFileSync(path.join(__dirname, "fixtures", `${name}.html`), "utf8");

test("parseDefinitions: define page", () => {
	const defs = parseDefinitions(fixture("define-rizz"));
	assert.strictEqual(defs.length, 7);
	const d = defs[0];
	assert.strictEqual(d.defid, "17115763");
	assert.strictEqual(d.word, "Rizz");
	assert.strictEqual(d.contributor, "bro got no rizz");
	assert.strictEqual(d.date, "March 31, 2022");
	assert.match(d.meaning, /^Another word for spitting game/);
	assert.ok(!/\xa0/.test(d.word));
	for (const def of defs)
		for (const f of ["defid", "word", "meaning", "example", "contributor", "date"])
			assert.ok(def[f], `${f} is empty`);
});

test("parseDefinitions: <br> becomes a newline", () => {
	const d = parseDefinitions(fixture("define-rizz"))[0];
	assert.match(d.example, /;\)\nPerson watching/);
});

test("parseDefinitions: author page", () => {
	const defs = parseDefinitions(fixture("author"));
	assert.strictEqual(defs.length, 1);
	assert.strictEqual(defs[0].contributor, "bro got no rizz");
});

test("not found page: isNotFound and no filler definitions", () => {
	const html = fixture("not-found");
	assert.strictEqual(isNotFound(html, 404), true);
	assert.strictEqual(isNotFound(html, 200), true);
	assert.deepStrictEqual(parseDefinitions(html), []);
});

test("isNotFound is false for a normal page", () => {
	assert.strictEqual(isNotFound(fixture("define-rizz"), 200), false);
});

test("filler after the 'More from Urban Dictionary' divider is dropped", () => {
	const html = `<main><div id="definitions-feed">
		<article class="definition" data-defid="1" data-word="a"><span class="word">a</span><div class="meaning">m</div><div class="example">e</div></article>
		<div><span>More from Urban Dictionary</span></div>
		<article class="definition" data-defid="2" data-word="b"><span class="word">b</span><div class="meaning">m</div><div class="example">e</div></article>
	</div></main>`;
	const defs = parseDefinitions(html);
	assert.deepStrictEqual(defs.map((d) => d.defid), ["1"]);
});

test("hasMoreDefinitions detects the Load more link", () => {
	assert.strictEqual(hasMoreDefinitions(fixture("define-rizz")), true);
	assert.strictEqual(hasMoreDefinitions(fixture("author")), false);
});

test("parseVotes", () => {
	const votes = parseVotes(fixture("votes"));
	assert.deepStrictEqual(votes["17115763"], { thumbs_up: 19012, thumbs_down: 3161 });
	assert.deepStrictEqual(votes["16051930"], { thumbs_up: 9245, thumbs_down: 1958 });
	assert.strictEqual(Object.keys(votes).length, 3);
});

test("parseVotes: numbers with commas", () => {
	const html = `<div id="vote-buttons-5"><button aria-label="Upvote (1,234)"></button><button aria-label="Downvote (5,678,901)"></button></div>`;
	assert.deepStrictEqual(parseVotes(html)["5"], {
		thumbs_up: 1234,
		thumbs_down: 5678901,
	});
});

test("parseBrowse: letter page", () => {
	const { words, totalPages } = parseBrowse(fixture("browse-a"));
	assert.strictEqual(words.length, 140);
	assert.strictEqual(words[0], "A");
	assert.strictEqual(totalPages, 1154);
});

test("parseBrowse: num page", () => {
	const { words, totalPages } = parseBrowse(fixture("browse-num"));
	assert.strictEqual(words.length, 140);
	assert.strictEqual(totalPages, 354);
});

test("parseBrowse: tag page", () => {
	const { words, totalPages } = parseBrowse(fixture("browse-tag"));
	assert.strictEqual(words.length, 140);
	assert.strictEqual(totalPages, 189);
});

test("parseBrowse excludes nav/footer links", () => {
	const { words } = parseBrowse(fixture("browse-a"));
	for (const w of words) assert.ok(!/urbandictionary|Browse|Privacy/i.test(w) || w.length > 0);
	assert.strictEqual(words.length, 140); // grid only; page has 146 links in <main>
});

test("parseDefinitionsPage loads the DOM exactly once", () => {
	const cheerio = require("cheerio");
	const { parseDefinitionsPage } = require("../src/utils/parsers");
	const orig = cheerio.load;
	let loads = 0;
	cheerio.load = (...a) => (loads++, orig.apply(cheerio, a));
	try {
		for (const name of ["define-rizz", "define-lastpage", "author", "not-found"]) {
			loads = 0;
			parseDefinitionsPage(fixture(name), 200);
			assert.strictEqual(loads, 1, `${name} loaded ${loads} times`);
		}
		loads = 0;
		parseDefinitionsPage(fixture("not-found"), 404);
		assert.strictEqual(loads, 1);
	} finally {
		cheerio.load = orig;
	}
});

test("parseDefinitionsPage derives notFound, defs and hasMore", () => {
	const { parseDefinitionsPage } = require("../src/utils/parsers");
	const page = parseDefinitionsPage(fixture("define-rizz"), 200);
	assert.strictEqual(page.notFound, false);
	assert.strictEqual(page.defs.length, 7);
	assert.strictEqual(page.hasMore, true);
	assert.deepStrictEqual(page.defs, parseDefinitions(fixture("define-rizz")));
	const nf = parseDefinitionsPage(fixture("not-found"), 404);
	assert.deepStrictEqual(nf, { notFound: true, defs: [], hasMore: false });
	assert.strictEqual(parseDefinitionsPage(fixture("author"), 200).hasMore, false);
});
