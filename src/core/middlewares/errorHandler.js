function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function notFoundHandler(req, res, next) {
  const isAjax =
    req.xhr ||
    (req.headers.accept && req.headers.accept.includes('application/json'));

  if (isAjax) {
    return res.status(404).json({
      success: false,
      message: 'Endpoint atau halaman tidak ditemukan.'
    });
  }

  return res.status(404).render('errors/404', {
    title: 'Halaman Tidak Ditemukan (404)',
    layout: false
  });
}

function globalErrorHandler(err, req, res, next) {
  console.error(`[ERROR] ${req.method} ${req.originalUrl}:`, err);

  const statusCode = err.statusCode || 500;
  const message =
    process.env.NODE_ENV === 'production' && statusCode === 500
      ? 'Terjadi kesalahan internal pada server.'
      : err.message || 'Terjadi kesalahan pada sistem.';

  const isAjax =
    req.xhr ||
    (req.headers.accept && req.headers.accept.includes('application/json'));

  if (isAjax) {
    return res.status(statusCode).json({
      success: false,
      message
    });
  }

  return res.status(statusCode).render('errors/500', {
    title: `Kesalahan Sistem (${statusCode})`,
    message,
    layout: false
  });
}

module.exports = {
  asyncHandler,
  notFoundHandler,
  globalErrorHandler
};