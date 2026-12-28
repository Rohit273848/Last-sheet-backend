function notFound(req, res, _next) {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

function errorHandler(err, _req, res, _next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || "Internal server error";

  // Invalid MongoDB ObjectId
  if (err.name === "CastError") {
    statusCode = 400;
    message = `Invalid ${err.path || "identifier"} format`;
  }

  // Duplicate unique index value (email, progress record, bookmark)
  let field;
  if (err.code === 11000) {
    statusCode = 409;
    const fields = Object.keys(err.keyPattern || {});
    if (fields.length === 1) {
      field = fields[0];
    }
    message = fields.length
      ? `Duplicate entry for: ${fields.join(", ")}`
      : "Resource already exists";
  }

  // Mongoose schema validation error
  if (err.name === "ValidationError") {
    statusCode = 400;
    const messages = Object.values(err.errors || {}).map((item) => item.message);
    message = messages.join(". ") || "Invalid input data";
  }

  // JWT errors that slip past route middleware
  if (err.name === "JsonWebTokenError") {
    statusCode = 401;
    message = "Invalid authentication token";
  }
  if (err.name === "TokenExpiredError") {
    statusCode = 401;
    message = "Authentication token expired";
  }

  // Hide internal details in production
  if (statusCode === 500 && process.env.NODE_ENV === "production") {
    message = "Something went wrong on the server";
  }

  console.error(
    `[ERROR] ${_req.method} ${_req.originalUrl} -> ${statusCode}: ${message}`
  );

  const response = {
    success: false,
    message,
    ...(field ? { field } : {}),
  };

  if (process.env.NODE_ENV !== "production" && statusCode === 500) {
    response.stack = err.stack;
  }

  res.status(statusCode).json(response);
}

module.exports = { notFound, errorHandler };
