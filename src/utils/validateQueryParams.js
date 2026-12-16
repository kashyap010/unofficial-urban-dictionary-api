const { getYesterdayDate } = require("./dateUtils");
const { resolveTag } = require("./browseTargets");
const { MAX_PAGES_PER_REQUEST } = require("../config");

function validateQueryParams(params) {
	const validParams = {
		term: (value) => value.trim().length > 0,
		author: (value) => value.trim().length > 0,
		date: (value) => /^\d{4}-\d{2}-\d{2}$/.test(value),
		strict: (value) => value === "false" || value === "true",
		limit: (value) => value === "none" || (!isNaN(value) && value > 0),
		matchCase: (value) => value === "false" || value === "true",
		character: (value) => /^([A-Za-z*]|new)$/i.test(value),
		tag: (value) => resolveTag(value) !== null,
		page: (value) => value === "false" || (!isNaN(value) && value >= 1),
		multiPage: (value) =>
			value === "false" ||
			(/^\d+-\d+$/.test(value) &&
				value.split("-").every((p) => parseInt(p) >= 1)),
	};

	for (const [param, value] of Object.entries(params)) {
		if (!validParams[param] || !validParams[param](value)) {
			return {
				valid: false,
				message: `Invalid value for query parameter '${param}'`,
			};
		}
	}

	const { date } = params;
	if (date) {
		const yesterdayDate = getYesterdayDate();
		if (date > yesterdayDate) {
			return {
				valid: false,
				message: `Date must be on or before ${yesterdayDate}`,
			};
		}
	}

	const { multiPage } = params;
	if (multiPage !== undefined && multiPage !== "false") {
		const [start, end] = multiPage.split("-").map((p) => parseInt(p));
		if (end < start) {
			return {
				valid: false,
				message: "Ending page must be greater than or equal to starting page",
			};
		}
		if (end - start + 1 > MAX_PAGES_PER_REQUEST) {
			return {
				valid: false,
				message: `multiPage may span at most ${MAX_PAGES_PER_REQUEST} pages`,
			};
		}
	}

	return {
		valid: true,
	};
}

// /api/browse needs exactly one of character or tag
function validateBrowseTarget({ character, tag } = {}) {
	if (character && tag)
		return {
			valid: false,
			message: "Provide either 'character' or 'tag', not both",
		};
	if (!character && !tag)
		return {
			valid: false,
			message: "Either the 'character' or 'tag' query parameter is required",
		};
	return { valid: true };
}

module.exports = validateQueryParams;
module.exports.validateBrowseTarget = validateBrowseTarget;
