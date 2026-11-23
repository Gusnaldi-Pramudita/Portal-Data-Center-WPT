function requireJsonObject(req, res, next) {
  if (!req.is("application/json")) {
    return res.status(415).json({ error: "Permintaan harus menggunakan Content-Type application/json." });
  }
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return res.status(400).json({ error: "Body permintaan harus berupa objek JSON." });
  }
  next();
}

module.exports = { requireJsonObject };
