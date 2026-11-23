function requireInternal(req, res, next) {
  if (req.session.user.role !== "admin") {
    return res.status(403).json({ error: "Portal ini hanya tersedia untuk tim internal WPT." });
  }
  next();
}

function requireCustomer(req, res, next) {
  if (req.session.user.role !== "client") {
    return res.status(403).json({ error: "Portal ini hanya tersedia untuk akun customer." });
  }
  next();
}

function requireCustomerPermission(permission) {
  return (req, res, next) => {
    if (req.session.user.role !== "client") {
      return res.status(403).json({ error: "Izin ini hanya berlaku untuk akun customer." });
    }
    if (req.session.user.permissions?.[permission] !== true) {
      return res.status(403).json({ error: "Fitur ini belum diaktifkan untuk akun Anda. Hubungi administrator WPT." });
    }
    next();
  };
}

function requireCustomerOwner(req, res, next) {
  const user = req.session.user;
  if (user.role !== "client" || user.accountType === "staff") {
    return res.status(403).json({ error: "Pengelolaan akun hanya tersedia untuk akun utama customer." });
  }
  if (user.permissions?.manageStaff !== true) {
    return res.status(403).json({ error: "Izin pengelolaan staff belum diaktifkan oleh Admin WPT." });
  }
  next();
}

module.exports = { requireInternal, requireCustomer, requireCustomerPermission, requireCustomerOwner };
