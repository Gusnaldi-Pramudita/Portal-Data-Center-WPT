const { requestBillingApi, fetchBillingPdf, isBillingConfigured } = require("../services/billingProxyService");

function buildQuery(query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      params.set(key, String(value).trim());
    }
  }
  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}

async function forward(req, res, method, path, body = undefined) {
  const result = await requestBillingApi(req.session.user, method, path, body);
  return res.status(result.status).json(result.data);
}

async function status(req, res) {
  res.json({ configured: isBillingConfigured() });
}

async function summary(req, res) {
  return forward(req, res, "GET", "/api/billing/summary");
}

async function listCustomers(req, res) {
  return forward(req, res, "GET", `/api/billing/customers${buildQuery(req.query)}`);
}

async function createCustomer(req, res) {
  return forward(req, res, "POST", "/api/billing/customers", req.body);
}

async function updateCustomer(req, res) {
  const id = encodeURIComponent(req.params.id);
  return forward(req, res, "PATCH", `/api/billing/customers/${id}`, req.body);
}

async function listServicePlans(req, res) {
  return forward(req, res, "GET", `/api/billing/service-plans${buildQuery(req.query)}`);
}

async function createServicePlan(req, res) {
  return forward(req, res, "POST", "/api/billing/service-plans", req.body);
}

async function updateServicePlan(req, res) {
  const id = encodeURIComponent(req.params.id);
  return forward(req, res, "PATCH", `/api/billing/service-plans/${id}`, req.body);
}

async function listSubscriptions(req, res) {
  return forward(req, res, "GET", `/api/billing/subscriptions${buildQuery(req.query)}`);
}

async function createSubscription(req, res) {
  return forward(req, res, "POST", "/api/billing/subscriptions", req.body);
}

async function updateSubscription(req, res) {
  const id = encodeURIComponent(req.params.id);
  return forward(req, res, "PATCH", `/api/billing/subscriptions/${id}`, req.body);
}

async function listInvoices(req, res) {
  return forward(req, res, "GET", `/api/billing/invoices${buildQuery(req.query)}`);
}

async function getInvoice(req, res) {
  const id = encodeURIComponent(req.params.id);
  return forward(req, res, "GET", `/api/billing/invoices/${id}`);
}

async function createInvoice(req, res) {
  return forward(req, res, "POST", "/api/billing/invoices", req.body);
}

async function transitionInvoiceStatus(req, res) {
  const id = encodeURIComponent(req.params.id);
  return forward(req, res, "PATCH", `/api/billing/invoices/${id}/status`, req.body);
}

async function recordPayment(req, res) {
  const id = encodeURIComponent(req.params.id);
  return forward(req, res, "POST", `/api/billing/invoices/${id}/payments`, req.body);
}

async function downloadInvoicePdf(req, res) {
  const result = await fetchBillingPdf(req.session.user, req.params.id);
  if (result.status !== 200) {
    return res.status(result.status).json(result.data);
  }
  res.setHeader("Content-Type", result.contentType);
  res.setHeader("Content-Disposition", result.contentDisposition);
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).send(result.buffer);
}

module.exports = {
  status,
  summary,
  listCustomers,
  createCustomer,
  updateCustomer,
  listServicePlans,
  createServicePlan,
  updateServicePlan,
  listSubscriptions,
  createSubscription,
  updateSubscription,
  listInvoices,
  getInvoice,
  createInvoice,
  transitionInvoiceStatus,
  recordPayment,
  downloadInvoicePdf
};
