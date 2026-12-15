module.exports = function markPanelListOwner(req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  // These routes run authentication and account checks before reaching this middleware.
  res.set('X-Panel-Owner', String(req.userId));
  next();
};
