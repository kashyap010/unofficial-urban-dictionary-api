const path = require("path");
const { renderMainHtml, findViewsDir } = require("../utils/renderMainHtml");

const {
	searchController,
	randomController,
	browseController,
	authorController,
	dateController,
} = require("../controllers");
const errorHandler = require("../controllers/errorHandler");
const createRateLimiter = require("../middleware/rateLimit");
const createNewLookupLimiter = require("../middleware/newLookupLimit");

function setupRoutes(app, { rateLimitPerMin, newLookups } = {}) {
	const mainHtml = renderMainHtml();

	app.get("/sitemap.xml", (req, res) => {
		res.sendFile(path.join(findViewsDir(), "sitemap.xml"));
	});

	// Rate limit + safe default cache header for everything under /api.
	// Controllers override Cache-Control for cacheable successes.
	app.use("/api", createRateLimiter(rateLimitPerMin));
	app.use("/api", createNewLookupLimiter(newLookups));
	app.use("/api", (req, res, next) => {
		res.set("Cache-Control", "no-store");
		next();
	});

	app.get("/api", (req, res) => {
		res.status(200).json({
			statusCode: 200,
			message: "Welcome to the Unofficial Urban Dictionary API",
			visitThisUrlForDocs: "https://unofficialurbandictionaryapi.com",
		});
	});

	app.get(["/", "/search"], (req, res) => {
		res.type("html").send(mainHtml);
	});

	app.get("/api/search", searchController);

	app.get("/api/random", randomController);

	app.get("/api/browse", browseController);

	app.get("/api/author", authorController);

	app.get("/api/date", dateController);

	app.use(errorHandler);
}

module.exports = setupRoutes;
