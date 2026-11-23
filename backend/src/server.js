const path = require("node:path");
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const config = require("./config/env");
const { csrfProtection } = require("./middlewares/csrf");
const authRoutes = require("./routes/authRoutes");
const inventoryRoutes = require("./routes/inventoryRoutes");
const ticketRoutes = require("./routes/ticketRoutes");
const portalRoutes = require("./routes/portalRoutes");
const internalRoutes = require("./routes/internalRoutes");
const customerRoutes = require("./routes/customerRoutes");

function createApp() {
  const app = express();
  const frontendDist = path.resolve(__dirname, "../../frontend/dist");
  app.disable("x-powered-by");
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        imgSrc: ["'self'", "data:"],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        styleSrcAttr: ["'unsafe-inline'"]
      }
    }
  }));
  app.use(express.json({ limit: "32kb" }));
  app.use(session({
    name: "wpt.sid",
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "strict",
      secure: config.isProduction,
      maxAge: 8 * 60 * 60 * 1000
    }
  }));
  app.use(csrfProtection);
  app.use("/api/auth", authRoutes);
  app.use("/api/internal", internalRoutes);
  app.use("/api/customer", customerRoutes);
  app.use("/api/items", inventoryRoutes);
  app.use("/api/tickets", ticketRoutes);
  app.use("/api", portalRoutes);

  app.use("/api", (req, res) => res.status(404).json({ error: "Endpoint tidak ditemukan." }));
  app.use(express.static(frontendDist));
  app.use((req, res, next) => {
    if (req.method !== "GET" || path.extname(req.path)) return next();
    res.sendFile(path.join(frontendDist, "index.html"), (error) => {
      if (error && !res.headersSent) next();
    });
  });
  app.use((error, req, res, next) => {
    console.error("Permintaan gagal:", error.message);
    if (res.headersSent) return next(error);
    res.status(error.status || 500).json({ error: error.status && error.status < 500 ? error.message : "Terjadi kesalahan pada server." });
  });
  return app;
}

function startServer() {
  const app = createApp();
  return app.listen(config.port, () => {
    console.log(`WPT Data Center API berjalan di http://localhost:${config.port}`);
    if (!config.isProduction && process.env.NODE_ENV !== "test") {
      console.log("Akun demo (kata sandi semua: WptDemo2026!): admin@wpt.local, klien@wpt.local");
    }
  });
}

if (require.main === module) startServer();

module.exports = { createApp, startServer };
