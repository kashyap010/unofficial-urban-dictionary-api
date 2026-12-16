function errorHandler(err, req, res, next) {
	const statusCode = err.statusCode || 500;
	const message = err.message || "Internal Server Error";

	res.set("Cache-Control", "no-store");
	res.status(statusCode).json({
		statusCode,
		error: err.error || "Server Error",
		message,
	});
}

module.exports = errorHandler;
