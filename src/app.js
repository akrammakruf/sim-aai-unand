const path = require('path');
const express = require('express');
const expressLayouts = require('express-ejs-layouts');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const helmet = require('helmet');
const compression = require('compression');

const { pool } = require('./core/config/database');
const { generalLimiter } = require('./core/middlewares/rateLimiter');
const { csrfProtection } = require('./core/middlewares/csrf');
const { attachPermissions } = require('./core/middlewares/rbac');
const { notFoundHandler, globalErrorHandler } = require('./core/middlewares/errorHandler');
const akademikService = require('./modules/akademik/akademik.service');
const routes = require('./routes');

const app = express();

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'https://cdn.tailwindcss.com', 'https://cdn.jsdelivr.net'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdn.jsdelivr.net'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        workerSrc: ["'self'", 'blob:', 'https://cdn.jsdelivr.net'],
        connectSrc: ["'self'", 'https://cdn.jsdelivr.net']
      }
    }
  })
);

app.use(compression());
app.use(generalLimiter);

app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '1d' }));

app.set('view engine', 'ejs');
app.set('views', [
  path.join(__dirname, 'modules'),
  path.join(__dirname, 'shared-views')
]);
app.use(expressLayouts);

const sessionStore = new MySQLStore(
  {
    clearExpired: true,
    checkExpirationInterval: 900000,
    expiration: Number(process.env.SESSION_MAX_AGE) || 86400000
  },
  pool
);

app.use(
  session({
    key: 'aai_unand_sid',
    secret: process.env.SESSION_SECRET || 'dev_secret_aai_unand_2026',
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: Number(process.env.SESSION_MAX_AGE) || 86400000
    }
  })
);

app.use(csrfProtection);
app.use(attachPermissions);

app.use(async (req, res, next) => {
  try {
    res.locals.currentUser = req.session.user || null;
    res.locals.flash = req.session.flash || null;
    delete req.session.flash;
    res.locals.currentPath = req.path;
    res.locals.activePeriode = req.session.user
      ? await akademikService.getCachedActivePeriode()
      : null;
    return next();
  } catch (err) {
    return next(err);
  }
});

app.use('/', routes);

app.use(notFoundHandler);
app.use(globalErrorHandler);

module.exports = app;