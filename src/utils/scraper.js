const axios = require("axios");
const { getPreviousDate } = require("../utils/dateUtils");
const { characterToSlug } = require("./browseTargets");
const {
	isNotFound,
	hasMoreDefinitions,
	parseDefinitions,
	parseBrowse,
	parseLegacyWordList,
} = require("./parsers");

const config = require("../config");
const { createUpstream, BASE_URL } = require("./upstream");

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// What we cache per UD page: the parsed result, never the HTML.
const parseDefinitionsPage = (html, status) => {
	const notFound = isNotFound(html, status);
	const defs = notFound ? [] : parseDefinitions(html);
	return { notFound: notFound || !defs.length, defs, hasMore: !notFound && hasMoreDefinitions(html) };
};
const parseBrowsePage = (html) => {
	const { words, totalPages } = parseBrowse(html);
	return { notFound: !words.length, words, totalPages };
};
const parseLegacyPage = (html) => {
	const words = parseLegacyWordList(html);
	return { notFound: !words.length, words, totalPages: 1 };
};
const ttlFor = (kind) => (value) =>
	value.notFound ? config.TTL.notFound : config.TTL[kind];

function pageRange(page, multiPage) {
	if (page !== "false")
		return multiPage === "false"
			? [page, page].map((i) => parseInt(i))
			: multiPage.split("-").map((i) => parseInt(i)); // single page : override
	return multiPage === "false"
		? [1, 5] // default 5 pages
		: multiPage.split("-").map((i) => parseInt(i)); // user entered pages
}

function buildResponse(base, results, params, totalPages) {
	return {
		...base,
		found: results.length ? true : false,
		params,
		totalPages,
		data: results,
	};
}

function createScraper(upstream) {

async function scraper(
	path,
	{
		term,
		author,
		date,
		strict,
		limit,
		matchCase,
		character,
		tag,
		scrapeType = "search",
		page,
		multiPage,
	} = {},
	ctx = {}
) {
	const fetchDefs = (url) =>
		upstream.getPage(
			url,
			{
				parse: parseDefinitionsPage,
				ttlFor: ttlFor("definition"),
				cacheable: path !== "random.php", // random is never cached
			},
			ctx
		);
	const fetchBrowse = (url, parse) =>
		upstream.getPage(url, { parse, ttlFor: ttlFor("browse") }, ctx);

	async function attachVotes(defs) {
		const votes = await upstream.getVotes(
			defs.map((d) => d.defid).filter(Boolean),
			ctx
		);
		return defs.map((d) => ({
			...d,
			thumbs_up: votes[d.defid] ? votes[d.defid].thumbs_up : null,
			thumbs_down: votes[d.defid] ? votes[d.defid].thumbs_down : null,
		}));
	}

	try {
		const params = {
			strict,
			limit,
			matchCase,
			character,
			tag: tag && tag.name,
			scrapeType,
			page,
			multiPage,
		};
		const maxResults = limit !== "none" ? parseInt(limit) : Infinity;
		let [currentPage, maxPage] = pageRange(page, multiPage);

		if (scrapeType === "search" || scrapeType === "author")
			return await scrapeDefinitions();
		return await scrapeWordLists();

		async function scrapeDefinitions() {
			let urlOf;
			let first;
			if (scrapeType === "author") {
				urlOf = (p) =>
					`${BASE_URL}/author.php?author=${encodeURIComponent(author)}&page=${p}`;
				first = await fetchDefs(urlOf(1));
			} else {
				if (path === "random.php") {
					// random.php serves a feed of random definitions (single page)
					first = await fetchDefs(`${BASE_URL}/random.php`);
				} else {
					first = await fetchDefs(
						`${BASE_URL}/define.php?term=${encodeURIComponent(term)}`
					);
				}
				urlOf = (p) =>
					`${BASE_URL}/define.php?term=${encodeURIComponent(term)}&page=${p}`;
			}

			const base =
				scrapeType === "author" ? { author } : term ? { term } : {};
			const empty = buildResponse(base, [], params, null);
			if (first.notFound) return empty;

			const firstDefs = first.defs;

			if (scrapeType === "search" && path !== "random.php") {
				const firstWord = firstDefs[0].word;
				if (firstWord !== term && JSON.parse(matchCase)) return empty;
				else if (firstWord !== term) term = firstWord;
			}

			const results = [];
			while (currentPage <= maxPage && results.length < maxResults) {
				const pg =
					currentPage === 1 || path === "random.php"
						? first
						: await fetchDefs(urlOf(currentPage));
				if (pg.notFound) break;
				let defs = pg.defs;
				// past the last page UD pads with unrelated definitions
				if (scrapeType === "search" && path !== "random.php")
					defs = defs.filter(
						(d) => d.word.toLowerCase() === term.toLowerCase()
					);
				if (!defs.length) break;

				defs = defs.slice(0, maxResults - results.length);
				results.push(...(await attachVotes(defs)));

				if (path === "random.php" || !pg.hasMore) break;
				currentPage++;
			}

			return buildResponse(
				scrapeType === "search" && term ? { term } : base,
				results,
				params,
				null
			);
		}

		async function scrapeWordLists() {
			const isDate = scrapeType === "date";
			const isLegacyBrowse = scrapeType === "browse" && DATE_RE.test(character);
			const legacy = isDate || isLegacyBrowse;
			const urlOf = (p) => {
				if (legacy) {
					const q = isDate ? `date=${date}` : `date=${character}`;
					return `${BASE_URL}/${path}?${q}${p > 1 ? `&page=${p}` : ""}`;
				}
				const slug = tag ? tag.slug : characterToSlug(character);
				return `${BASE_URL}/browse/${slug}?page=${p}`;
			};

			const results = [];
			let totalPages = 1;
			while (currentPage <= maxPage) {
				let words;
				if (legacy) {
					({ words } = await fetchBrowse(urlOf(currentPage), parseLegacyPage));
					// archived: walk back to the previous day if a date has no words
					if (isLegacyBrowse && !results.length && !words.length) {
						character = getPreviousDate(character);
						continue;
					}
				} else {
					({ words, totalPages } = await fetchBrowse(
						urlOf(currentPage),
						parseBrowsePage
					));
				}
				if (!words.length) break;

				for (const word of words) {
					results.push(word);
					if (results.length === maxResults) break;
				}
				if (results.length === maxResults) break;
				if (!legacy && currentPage >= totalPages) break;
				currentPage++;
			}

			let base = {};
			if (scrapeType === "browse")
				base = tag
					? { tag: tag.name }
					: { character: isLegacyBrowse ? "new" : character };
			else if (isDate) base = { date };
			params.character = tag ? undefined : character;
			return buildResponse(base, results, params, totalPages);
		}
	} catch (e) {
		if (!e.isUpstream) console.log("Scraping error\n", e);
		return e;
	}
}

return scraper;
}

const scraper = createScraper(
	createUpstream({
		http: axios,
		config: { ...config, maxConcurrency: config.getMaxConcurrency() },
	})
);
scraper.createScraper = createScraper;

module.exports = scraper;
