const { data, publicUser, getCustomerOwner, isCustomerActive } = require("../models/store");

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "Silakan masuk untuk melanjutkan." });
  const account = data.users.find((user) => user.id === req.session.user.id);
  if (!account) return res.status(401).json({ error: "Akun tidak lagi tersedia. Silakan masuk kembali." });
  const customerOwner = account.role === "client" ? getCustomerOwner(account) : null;
  if (account.role === "client" && (!isCustomerActive(account) || !isCustomerActive(customerOwner))) {
    const rejected = account.accountStatus === "rejected" || customerOwner?.accountStatus === "rejected";
    return req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie("wpt.sid");
      res.status(403).json({
        error: rejected
          ? "Akun customer belum disetujui. Hubungi tim WPT."
          : "Akun customer masih menunggu persetujuan Admin WPT."
      });
    });
  }
  if (req.session.authVersion !== (account.authVersion || 0)) {
    return req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie("wpt.sid");
      res.status(401).json({ error: "Kata sandi akun telah diperbarui. Silakan masuk kembali." });
    });
  }
  req.session.user = publicUser(account);
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.user) return res.status(401).json({ error: "Silakan masuk untuk melanjutkan." });
    if (!roles.includes(req.session.user.role)) return res.status(403).json({ error: "Anda tidak memiliki akses untuk tindakan ini." });
    next();
  };
}

module.exports = { requireAuth, requireRole };
