const express = require("express");
const { requireAuth } = require("../middlewares/auth");
const { requireCustomer, requireCustomerOwner, requireCustomerPermission } = require("../middleware/portalAccess");
const { requireJsonObject } = require("../middlewares/jsonBody");
const customer = require("../controllers/customerController");
const tickets = require("../controllers/ticketController");
const invoices = require("../controllers/invoiceController");
const inventory = require("../controllers/inventoryController");
const staff = require("../controllers/customerStaffController");
const arrivals = require("../controllers/arrivalController");
const router = express.Router();

router.use(requireAuth, requireCustomer);
router.get("/dashboard", customer.dashboard);
router.get("/servers", requireCustomerPermission("servers"), customer.listServers);
router.get("/inventory", requireCustomerPermission("requestInventory"), inventory.listCustomerItems);
router.post("/inventory", requireCustomerPermission("requestInventory"), requireJsonObject, inventory.requestCustomerItem);
router.get("/tickets", requireCustomerPermission("tickets"), tickets.listTickets);
router.post("/tickets", requireCustomerPermission("requestSmartHands"), requireJsonObject, tickets.createTicket);
router.get("/invoices", requireCustomerPermission("invoices"), invoices.listCustomer);
router.get("/invoices/:id/pdf", requireCustomerPermission("invoices"), invoices.download);
router.get("/staff", requireCustomerPermission("manageStaff"), requireCustomerOwner, staff.list);
router.post("/staff", requireCustomerPermission("manageStaff"), requireCustomerOwner, requireJsonObject, staff.create);
router.patch("/staff/:id", requireCustomerPermission("manageStaff"), requireCustomerOwner, requireJsonObject, staff.update);
router.get("/arrivals", requireCustomerPermission("arrivalRequests"), arrivals.listCustomer);
router.post("/arrivals", requireCustomerPermission("arrivalRequests"), requireJsonObject, arrivals.create);

module.exports = router;
