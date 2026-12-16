const cheerio = require("cheerio");

const FILLER_DIVIDER = /More from Urban Dictionary/i;

function toNumber(str) {
	const n = parseInt(String(str).replace(/[^\d]/g, ""), 10);
	return isNaN(n) ? null : n;
}

// Text of an element, with <br> turned into "\n"
function textWithBreaks($, el) {
	const $clone = $(el).clone();
	$clone.find("br").replaceWith("\n");
	return $clone
		.text()
		.replace(/\r\n?/g, "\n")
		.replace(/[ \t\xa0]+\n/g, "\n")
		.trim();
}

// Loaders: every exported parser accepts either an HTML string or an already
// loaded cheerio instance, so a page is parsed into a DOM exactly once.
const load = (htmlOrDom) =>
	typeof htmlOrDom === "string" ? cheerio.load(htmlOrDom) : htmlOrDom;

function isNotFound(htmlOrDom, status) {
	if (status === 404) return true;
	const $ = load(htmlOrDom);
	return /No definitions found for/i.test($("main").text() || $.text());
}

// True when the page has a "Load more" link (i.e. a next page of definitions)
function hasMoreDefinitions(htmlOrDom) {
	const $ = load(htmlOrDom);
	return $("main a[href*='page=']").filter((i, a) =>
		/load more/i.test($(a).text())
	).length > 0;
}

function parseDefinitions(htmlOrDom) {
	const $ = load(htmlOrDom);
	if (isNotFound($)) return [];

	const results = [];
	const $feed = $("#definitions-feed");
	const $scope = $feed.length ? $feed : $("main");
	let reachedFiller = false;

	$scope.children().each((i, child) => {
		if (reachedFiller) return;
		const $child = $(child);
		if (!$child.hasClass("definition") && FILLER_DIVIDER.test($child.text()) && !$child.find(".definition").length) {
			reachedFiller = true; // everything after this is unrelated filler
			return;
		}
		const $defs = $child.hasClass("definition") ? $child : $child.find(".definition");
		$defs.each((j, el) => {
			const $el = $(el);
			const $footer = $el.find("a[href^='/author.php']").first();
			const $footerRow = $footer.parent();
			const lastText = $footerRow
				.contents()
				.filter((k, n) => n.type === "text" && n.data.trim().length > 0)
				.last();
			const defid =
				$el.attr("data-defid") ||
				($el.find("[id^='vote-buttons-']").attr("id") || "").replace(
					"vote-buttons-",
					""
				);

			results.push({
				defid: defid || null,
				word: ($el.attr("data-word") || $el.find(".word").first().clone().children().remove().end().text()).trim(),
				meaning: textWithBreaks($, $el.find(".meaning").first()),
				example: textWithBreaks($, $el.find(".example").first()),
				contributor: $footer.text().trim(),
				date: lastText.length ? lastText[0].data.trim() : "",
			});
		});
	});
	return results;
}

// One DOM load -> { notFound, defs, hasMore } (what the scraper caches per page)
function parseDefinitionsPage(html, status) {
	const $ = cheerio.load(html);
	const notFound = isNotFound($, status);
	const defs = notFound ? [] : parseDefinitions($);
	return { notFound: notFound || !defs.length, defs, hasMore: !notFound && hasMoreDefinitions($) };
}

// -> { [defid]: { thumbs_up, thumbs_down } }
function parseVotes(html) {
	const $ = cheerio.load(html);
	const votes = {};
	$("[id^='vote-buttons-']").each((i, el) => {
		const defid = $(el).attr("id").replace("vote-buttons-", "");
		const up = ($(el).find("[aria-label^='Upvote']").attr("aria-label") || "").match(/\(([\d,]+)\)/);
		const down = ($(el).find("[aria-label^='Downvote']").attr("aria-label") || "").match(/\(([\d,]+)\)/);
		votes[defid] = {
			thumbs_up: up ? toNumber(up[1]) : null,
			thumbs_down: down ? toNumber(down[1]) : null,
		};
	});
	return votes;
}

// -> { words: string[], totalPages: number }
function parseBrowse(html) {
	const $ = cheerio.load(html);
	// only the word grid inside <main>; nav/sidebar/footer links are excluded
	const words = $("main div.grid a[href^='/define.php']")
		.map((i, a) => $(a).text().trim())
		.get()
		.filter(Boolean);

	let totalPages = 1;
	$("main a[href*='page=']").each((i, a) => {
		const m = ($(a).attr("href") || "").match(/\/browse\/[^?]+\?(?:.*&)?page=(\d+)/);
		if (m) totalPages = Math.max(totalPages, parseInt(m[1], 10));
	});
	return { words, totalPages };
}

// Legacy (pre-redesign) word list used by the archived date pages.
function parseLegacyWordList(html) {
	const $ = cheerio.load(html);
	return $("main")
		.find("ul")
		.first()
		.children("li")
		.map((i, li) => $(li).find("a").text())
		.get();
}

module.exports = {
	isNotFound,
	hasMoreDefinitions,
	parseDefinitions,
	parseDefinitionsPage,
	parseVotes,
	parseBrowse,
	parseLegacyWordList,
};
