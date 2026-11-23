const express = require("express");
const controller = require("../controllers/portalController");
const cabinets = require("../controllers/cabinetController");
const reportController = require("../controllers/reportController");
const { requireAuth, requireRole } = require("../middlewares/auth");
const { requireInternal } = require("../middleware/portalAccess");
const { requireJsonObject } = require("../middlewares/jsonBody");

const router = express.Router();
router.use(requireAuth, requireInternal);
router.get("/dashboard", controller.dashboard);
router.get("/cabinets", requireRole("admin"), cabinets.list);
router.post("/cabinets", requireRole("admin"), requireJsonObject, cabinets.create);
router.patch("/cabinets/:id", requireRole("admin"), requireJsonObject, cabinets.update);
router.get("/activity", requireRole("admin"), controller.listActivity);
router.get("/reports/:filename", reportController.download);

module.exports = router;
