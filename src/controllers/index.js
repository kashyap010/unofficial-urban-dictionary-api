const scraper = require("../utils/scraper");
const { getYesterdayDate } = require("../utils/dateUtils");
const validateQueryParams = require("../utils/validateQueryParams");
const { validateBrowseTarget } = validateQueryParams;
const { resolveTag } = require("../utils/browseTargets");
const { UD_DATE_PAGES_AVAILABLE } = require("../config");

function goneResponse(res, message) {
	return res.status(410).json({
		statusCode: 410,
		error: "Gone",
		message,
	});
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

	const response = await scraper("define.php", {
		term,
		strict,
		limit,
		matchCase,
		page,
		multiPage,
	});
	if (response instanceof Error) return next(response);
	if (response.data && !response.data.length)
		return res.status(404).json({
			statusCode: 404,
			...response,
			message: "No definitions found for this word",
		});
	res.status(200).json({
		statusCode: 200,
		...response,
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

	const response = await scraper("random.php", {
		strict,
		limit,
		matchCase,
		page,
		multiPage,
	});
	if (response instanceof Error) return next(response);
	if (response.data && !response.data.length)
		return res.status(404).json({
			statusCode: 404,
			...response,
			message: "No definitions found for this word",
		});
	res.status(200).json({
		statusCode: 200,
		...response,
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

	const response = await scraper(path, {
		character,
		tag: tag ? resolveTag(tag) : undefined,
		strict,
		limit,
		matchCase,
		scrapeType,
		page,
		multiPage,
	});
	if (response instanceof Error) return next(response);
	if (response.data && !response.data.length)
		return res.status(404).json({
			statusCode: 404,
			...response,
			message: tag
				? "No words found for this tag"
				: "No words found for this character",
		});
	res.status(200).json({
		statusCode: 200,
		...response,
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
	const response = await scraper("author.php", {
		author,
		strict,
		limit,
		matchCase,
		scrapeType,
		page,
		multiPage,
	});
	if (response instanceof Error) return next(response);
	if (response.data && !response.data.length)
		return res.status(404).json({
			statusCode: 404,
			...response,
			message: `No definitions by ${author}`,
		});
	res.status(200).json({
		statusCode: 200,
		...response,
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
	const response = await scraper("yesterday.php", {
		date,
		strict,
		limit,
		matchCase,
		scrapeType,
		page,
		multiPage,
	});
	if (response instanceof Error) return next(response);
	if (response.data && !response.data.length)
		return res.status(404).json({
			statusCode: 404,
			...response,
			message: `No words found on ${date}`,
		});
	res.status(200).json({
		statusCode: 200,
		...response,
	});
}

module.exports = {
	searchController,
	randomController,
	browseController,
	authorController,
	dateController,
};
