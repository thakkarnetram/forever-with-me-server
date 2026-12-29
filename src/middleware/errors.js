const {ZodError} = require('zod');

class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const notFound = (req, res) => res.status(404).json({message: 'Not found'});

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({message: err.message, ...err.extra});
  }
  if (err instanceof ZodError) {
    const [issue] = err.issues;
    return res.status(400).json({message: issue.message, field: issue.path.join('.')});
  }
  if (err.expose && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({message: 'That request could not be read.'});
  }
  // Name, code and stack only: messages from the database can quote user data.
  const at = (err.stack || '').split('\n').filter(line => line.trim().startsWith('at '));
  console.error(`${req.method} ${req.path} failed: ${err.name} ${err.code || ''}\n${at.join('\n')}`);
  return res.status(500).json({message: 'Something went wrong. Please try again.'});
};

module.exports = {HttpError, notFound, errorHandler};
