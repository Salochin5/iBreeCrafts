import multer from "multer";

const notFound = (req, res, next) => {
 const error = new Error(`Not Found - ${req.originalUrl}`);
 res.status(404);
 next(error);
};

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
 let statusCode = res.statusCode === 200 ? 500 : res.statusCode;
 let message = err.message;

 if (err.name === "CastError" && err.kind === "ObjectId") {
  statusCode = 404;
  message = "Resource not found";
 } else if (err.name === "ValidationError") {
  statusCode = 400;
 } else if (err.code === 11000) {
  statusCode = 400;
  message = "Duplicate value";
 } else if (err instanceof multer.MulterError) {
  statusCode = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
 } else if (err.status >= 400 && err.status < 500) {
  // body-parser errors and our own errors that carry a status.
  statusCode = err.status;
 }

 res.status(statusCode).json({
  message,
  ...(typeof err.issue === "string" ? { issue: err.issue } : {}),
  stack: process.env.NODE_ENV === "production" ? null : err.stack,
 });
};

export { notFound, errorHandler };
