const express = require("express");
const path = require("path");
const app = express();
const cors = require('cors');
const compression = require('compression')
const setupRoutes = require("./routes");

// Render sits behind one proxy: trust it so req.ip is the real client IP
app.set("trust proxy", 1);

app.use(
	cors({
		exposedHeaders: [
			"X-Cache",
			"RateLimit",
			"RateLimit-Policy",
			"Retry-After",
		],
	})
);

app.use(compression())

app.use(express.static("public"));

app.get("/health", (req, res) => {
	res.status(200).send("OK");
});

setupRoutes(app);

const PORT = process.env.PORT || 8080;
app.listen(PORT, () => {
	console.log(`http://localhost:${PORT}`);
});
