const express = require("express");
const controller = require("../controllers/inventoryController");
const { requireAuth, requireRole } = require("../middlewares/auth");
const { requireInternal } = require("../middleware/portalAccess");
const { requireJsonObject } = require("../middlewares/jsonBody");

const router = express.Router();
router.use(requireAuth, requireInternal);
router.get("/", controller.listItems);
router.post("/", requireRole("admin"), requireJsonObject, controller.createItem);

module.exports = router;
