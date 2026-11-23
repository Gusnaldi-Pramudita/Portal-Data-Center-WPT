const express = require("express");
const controller = require("../controllers/authController");
const { requireAuth, requireRole } = require("../middlewares/auth");
const { requireJsonObject } = require("../middlewares/jsonBody");
const { loginRateLimit } = require("../middlewares/loginRateLimit");
const { issueCsrfToken } = require("../middlewares/csrf");

const router = express.Router();
router.get("/me", controller.current);
router.get("/csrf", issueCsrfToken);
router.post("/login", requireJsonObject, loginRateLimit, controller.login);
router.post("/register", requireJsonObject, controller.register);
router.post("/logout", requireAuth, controller.logout);
router.get("/users", requireAuth, requireRole("admin"), controller.listUsers);
router.post("/users", requireAuth, requireRole("admin"), requireJsonObject, controller.createUser);

module.exports = router;
