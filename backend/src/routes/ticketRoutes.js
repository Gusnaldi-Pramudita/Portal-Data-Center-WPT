const express = require("express");
const controller = require("../controllers/ticketController");
const { requireAuth, requireRole } = require("../middlewares/auth");
const { requireInternal } = require("../middleware/portalAccess");
const { requireJsonObject } = require("../middlewares/jsonBody");

const router = express.Router();
router.use(requireAuth, requireInternal);
router.get("/", controller.listTickets);
router.post("/", requireJsonObject, controller.createTicket);
router.patch("/:id", requireRole("admin"), requireJsonObject, controller.updateTicket);

module.exports = router;
