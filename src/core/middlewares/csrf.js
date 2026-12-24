const crypto = require('crypto');

function csrfProtection(req, res, next) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }

  res.locals.csrfToken = req.session.csrfToken;

  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) {
    return next();
  }

  const submittedToken =
    (req.body && req.body._csrf) ||
    req.headers['x-csrf-token'] ||
    (req.query && req.query._csrf);

  if (!submittedToken || submittedToken !== req.session.csrfToken) {
    const isAjax =
      req.xhr ||
      (req.headers.accept && req.headers.accept.includes('application/json'));

    if (isAjax) {
      return res.status(403).json({
        success: false,
        message: 'Token keamanan (CSRF) tidak valid. Muat ulang halaman.'
      });
    }

    return res.status(403).render('errors/403', {
      title: 'Token Keamanan Tidak Valid (403)',
      layout: false
    });
  }

  return next();
}

module.exports = {
  csrfProtection
};