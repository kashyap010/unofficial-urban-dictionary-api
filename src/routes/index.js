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

function setupRoutes(app) {
	const mainHtml = renderMainHtml();

	app.get("/sitemap.xml", (req, res) => {
		res.sendFile(path.join(findViewsDir(), "sitemap.xml"));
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
