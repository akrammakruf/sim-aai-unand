const NodeCache = require('node-cache');

const appCache = new NodeCache({
  stdTTL: 300,
  checkperiod: 60,
  useClones: false
});

function invalidatePrefix(prefix) {
  const keys = appCache.keys();
  const matched = keys.filter((k) => k.startsWith(prefix));
  if (matched.length > 0) {
    appCache.del(matched);
  }
}

module.exports = {
  appCache,
  invalidatePrefix
};