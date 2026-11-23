const { data, getCustomerId, getCustomerEmail } = require("../models/store");

function dashboard(req, res) {
  const permissions = req.session.user.permissions || {};
  const customerId = getCustomerId(req.session.user);
  const customerEmail = getCustomerEmail(req.session.user);
  const servers = data.servers.filter((server) => server.customerId === customerId || server.customerEmail === customerEmail);
  const tickets = data.tickets.filter((ticket) => ticket.customerId === customerId);
  const invoices = data.invoices.filter((invoice) => invoice.customerId === customerId || invoice.customerEmail === customerEmail);
  const arrivals = data.arrivals.filter((arrival) => arrival.customerId === customerId);
  res.json({
    permissions,
    stats: {
      servers: permissions.servers ? servers.length : null,
      activeTickets: permissions.tickets ? tickets.filter((ticket) => ticket.status !== "Selesai").length : null,
      unpaidInvoices: permissions.invoices ? invoices.filter((invoice) => invoice.status !== "Lunas").length : null,
      arrivalRequests: permissions.arrivalRequests ? arrivals.filter((arrival) => arrival.status === "Menunggu").length : null
    },
    servers: permissions.servers ? servers.slice(0, 4) : [],
    tickets: permissions.tickets ? tickets.slice(0, 4) : [],
    invoices: permissions.invoices ? invoices.slice(0, 4) : [],
    arrivals: permissions.arrivalRequests ? arrivals.slice(0, 4) : []
  });
}

function listServers(req, res) {
  const customerId = getCustomerId(req.session.user);
  const customerEmail = getCustomerEmail(req.session.user);
  res.json(data.servers
    .filter((server) => server.customerId === customerId || server.customerEmail === customerEmail)
    .map((server) => {
      const item = data.items.find((entry) => entry.id === server.itemId);
      return {
        ...server,
        serial: item?.serial || "",
        assetId: item?.id || "",
        requestedAt: item?.requestedAt || item?.date || "",
        requestedBy: item?.requestedBy || "",
        approvalId: item?.approvalId || server.approvalId || "",
        approvedAt: item?.reviewedAt || server.approvedAt || "",
        approvedBy: item?.reviewer || server.approvedBy || ""
      };
    }));
}

module.exports = { dashboard, listServers };
