const scraper = require("../utils/scraper");
const { getYesterdayDate } = require("../utils/dateUtils");
const validateQueryParams = require("../utils/validateQueryParams");
const { validateBrowseTarget } = validateQueryParams;
const { resolveTag } = require("../utils/browseTargets");
const { UD_DATE_PAGES_AVAILABLE } = require("../config");

// Per-request cache context. The new-lookup limiter adds ctx.reserve(), which the
// upstream layer calls before fetching from UD; hit/miss/stale feed X-Cache.
const lookupCtx = (req) => req.lookupCtx || {};

function goneResponse(res, message) {
	return res.status(410).json({
		statusCode: 410,
		error: "Gone",
		message,
	});
}

// Sends a scraper result. Success and not-found are cacheable by clients/CDNs
// (public, max-age=300) except for /api/random and stale fallbacks (no-store).
// Everything else (errors, validation failures, 410) stays no-store.
function sendResult(res, ctx, response, { notFoundMessage, cacheable = true }) {
	const stale = ctx.stale > 0;
	res.set("X-Cache", stale ? "STALE" : ctx.miss > 0 || !ctx.hit ? "MISS" : "HIT");
	res.set(
		"Cache-Control",
		cacheable && !stale ? "public, max-age=300" : "no-store"
	);
	const extra = stale ? { stale: true } : {};
	if (response.data && !response.data.length)
		return res.status(404).json({
			statusCode: 404,
			...extra,
			...response,
			message: notFoundMessage,
		});
	return res.status(200).json({ statusCode: 200, ...extra, ...response });
}

async function searchController(req, res, next) {
	const {
		term,
		strict = "false",
		limit = "none",
		matchCase = "false",
		page = "1",
		multiPage = "false",
	} = req.query;

	if (!term)
		return res.status(400).json({
			error: "Bad request",
			message: "Term query parameter is required",
		});

	const validationResult = validateQueryParams({
		term,
		strict,
		limit,
		matchCase,
		page,
		multiPage,
	});
	if (!validationResult.valid)
		return res.status(400).json({
			statusCode: 400,
			error: "Bad request",
			message: validationResult.message,
		});

	const ctx = lookupCtx(req);
	const response = await scraper("define.php", {
		term,
		strict,
		limit,
		matchCase,
		page,
		multiPage,
	}, ctx);
	if (response instanceof Error) return next(response);
	sendResult(res, ctx, response, {
		notFoundMessage: "No definitions found for this word",
		cacheable: true,
	});
}

async function randomController(req, res, next) {
	const {
		strict = "false",
		limit = "none",
		matchCase = "false",
		page = "1",
		multiPage = "false",
	} = req.query;

	const validationResult = validateQueryParams({
		strict,
		limit,
		matchCase,
		page,
		multiPage,
	});
	if (!validationResult.valid)
		return res.status(400).json({
			statusCode: 400,
			error: "Bad request",
			message: validationResult.message,
		});

	const ctx = lookupCtx(req);
	const response = await scraper("random.php", {
		strict,
		limit,
		matchCase,
		page,
		multiPage,
	}, ctx);
	if (response instanceof Error) return next(response);
	sendResult(res, ctx, response, {
		notFoundMessage: "No definitions found for this word",
		cacheable: false,
	});
}

async function browseController(req, res, next) {
	const {
		strict = "false",
		limit = "none",
		matchCase = "false",
		page = "1",
		multiPage = "false",
	} = req.query;
	let { character, tag } = req.query;

	const targetResult = validateBrowseTarget({ character, tag });
	if (!targetResult.valid)
		return res.status(400).json({
			statusCode: 400,
			error: "Bad request",
			message: targetResult.message,
		});

	const validationResult = validateQueryParams({
		...(character ? { character } : {}),
		...(tag ? { tag } : {}),
		strict,
		limit,
		matchCase,
		page,
		multiPage,
	});
	if (!validationResult.valid)
		return res.status(400).json({
			statusCode: 400,
			error: "Bad request",
			message: validationResult.message,
		});

	const isNew = character && character.toLowerCase() === "new";
	if (isNew && !UD_DATE_PAGES_AVAILABLE)
		return goneResponse(
			res,
			'Urban Dictionary has removed browsing by date ("new"). This option is archived and will return if UD restores it.'
		);

	const scrapeType = "browse";
	let path = "browse.php";
	if (isNew) {
		path = "yesterday.php";
		character = getYesterdayDate();
	} else if (character) {
		character = character.toUpperCase();
	}

	const ctx = lookupCtx(req);
	const response = await scraper(path, {
		character,
		tag: tag ? resolveTag(tag) : undefined,
		strict,
		limit,
		matchCase,
		scrapeType,
		page,
		multiPage,
	}, ctx);
	if (response instanceof Error) return next(response);
	sendResult(res, ctx, response, {
		notFoundMessage: tag
				? "No words found for this tag"
				: "No words found for this character",
		cacheable: true,
	});
}

async function authorController(req, res, next) {
	const {
		author,
		strict = "false",
		limit = "none",
		matchCase = "false",
		page = "1",
		multiPage = "false",
	} = req.query;

	if (!author)
		return res.status(400).json({
			error: "Bad request",
			message: "Author query parameter is required",
		});

	const validationResult = validateQueryParams({
		author,
		strict,
		limit,
		matchCase,
		page,
		multiPage,
	});
	if (!validationResult.valid)
		return res.status(400).json({
			statusCode: 400,
			error: "Bad request",
			message: validationResult.message,
		});

	const scrapeType = "author";
	const ctx = lookupCtx(req);
	const response = await scraper("author.php", {
		author,
		strict,
		limit,
		matchCase,
		scrapeType,
		page,
		multiPage,
	}, ctx);
	if (response instanceof Error) return next(response);
	sendResult(res, ctx, response, {
		notFoundMessage: `No definitions by ${author}`,
		cacheable: true,
	});
}

async function dateController(req, res, next) {
	if (!UD_DATE_PAGES_AVAILABLE)
		return goneResponse(
			res,
			"Urban Dictionary has removed browsing by date. This endpoint is archived and will return if UD restores it."
		);

	const {
		date,
		strict = "false",
		limit = "none",
		matchCase = "false",
		page = "1",
		multiPage = "false",
	} = req.query;

	if (!date)
		return res.status(400).json({
			error: "Bad request",
			message: "Date query parameter is required",
		});

	const validationResult = validateQueryParams({
		date,
		strict,
		limit,
		matchCase,
		page,
		multiPage,
	});
	if (!validationResult.valid)
		return res.status(400).json({
			statusCode: 400,
			error: "Bad request",
			message: validationResult.message,
		});

	const scrapeType = "date";
	const ctx = lookupCtx(req);
	const response = await scraper("yesterday.php", {
		date,
		strict,
		limit,
		matchCase,
		scrapeType,
		page,
		multiPage,
	}, ctx);
	if (response instanceof Error) return next(response);
	sendResult(res, ctx, response, {
		notFoundMessage: `No words found on ${date}`,
		cacheable: true,
	});
}

module.exports = {
	searchController,
	randomController,
	browseController,
	authorController,
	dateController,
};
