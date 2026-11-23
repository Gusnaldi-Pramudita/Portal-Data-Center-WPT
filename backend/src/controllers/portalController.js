const { data } = require("../models/store");

function dashboard(req, res) {
  const isClient = req.session.user.role === "client";
  const items = isClient ? data.items.filter((item) => item.email === req.session.user.email) : data.items;
  const tickets = isClient ? data.tickets.filter((ticket) => ticket.requesterId === req.session.user.id) : data.tickets;
  const activeTickets = tickets.filter((ticket) => ticket.status !== "Selesai").length;
  const rackCapacity = data.cabinets.reduce((total, cabinet) => total + cabinet.totalU, 0);
  const rackUsed = data.cabinets.reduce((total, cabinet) => total + cabinet.usedU, 0);
  res.json({
    stats: {
      inventory: items.filter((item) => item.direction === "Masuk" && item.status === "Tersimpan").length,
      cabinets: isClient ? 0 : data.cabinets.length,
      activeTickets,
      rackUsage: rackCapacity ? Math.round((rackUsed / rackCapacity) * 100) : 0
    },
    recentItems: items.slice(0, 5),
    recentTickets: tickets.slice(0, 5),
    activity: isClient ? [] : data.activity.slice(0, 8),
    user: req.session.user
  });
}

function listActivity(req, res) {
  res.json(data.activity);
}

module.exports = { dashboard, listActivity };
