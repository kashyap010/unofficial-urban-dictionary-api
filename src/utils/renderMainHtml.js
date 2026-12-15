const fs = require("fs");
const path = require("path");

const GA_ID_PATTERN = /^G-[A-Z0-9]+$/;

// Works for `node src/server.js` (views/ at repo root) and the webpack bundle (dist/views).
function findViewsDir() {
	const candidates = [
		path.join(__dirname, "views"), // dist/bundle.js
		path.join(__dirname, "../../views"), // src/utils
		path.join(process.cwd(), "views"),
	];
	return candidates.find((dir) => fs.existsSync(path.join(dir, "main.html")));
}

function gaSnippet(id) {
	return `<!-- Google tag (gtag.js) -->
		<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
		<script>
			window.dataLayer = window.dataLayer || [];
			function gtag() {
				dataLayer.push(arguments);
			}
			gtag("js", new Date());

			gtag("config", "${id}");
		</script>`;
}

// Reads main.html once and injects the GA tag only if GA_MEASUREMENT_ID is valid.
function renderMainHtml() {
	const id = process.env.GA_MEASUREMENT_ID;
	const tag = id && GA_ID_PATTERN.test(id) ? gaSnippet(id) : "";
	const html = fs.readFileSync(path.join(findViewsDir(), "main.html"), "utf8");
	return html.replace("<!-- GA_TAG -->", () => tag);
}

module.exports = { renderMainHtml, findViewsDir };
