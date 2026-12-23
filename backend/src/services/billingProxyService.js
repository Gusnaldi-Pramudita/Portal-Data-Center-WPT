const crypto = require("node:crypto");
const env = require("../config/env");

function getBillingConfig() {
  const url = env.billingApi?.url || "";
  const sharedSecret = env.billingApi?.sharedSecret || "";
  const timeoutMs = Number(env.billingApi?.timeoutMs || 15000);
  return { url, sharedSecret, timeoutMs };
}

function isBillingConfigured() {
  const { url, sharedSecret } = getBillingConfig();
  return Boolean(url && sharedSecret);
}

function signBridgeHeaders(user, sharedSecret, nowSeconds = Math.floor(Date.now() / 1000)) {
  const actorId = String(user?.id || "");
  const actorEmail = String(user?.email || "");
  const actorName = String(user?.name || user?.email || "Portal Admin");
  const actorRole = String(user?.role || "admin");
  const timestamp = String(nowSeconds);
  const payload = `${timestamp}|${actorId}|${actorEmail}|${actorRole}`;
  const signature = crypto
    .createHmac("sha256", sharedSecret)
    .update(payload)
    .digest("hex");

  return {
    "X-WPT-Actor-Id": actorId,
    "X-WPT-Actor-Email": actorEmail,
    "X-WPT-Actor-Name": actorName,
    "X-WPT-Actor-Role": actorRole,
    "X-WPT-Actor-Timestamp": timestamp,
    "X-WPT-Signature": signature
  };
}

async function requestBillingApi(user, method, path, body = undefined) {
  const { url, sharedSecret, timeoutMs } = getBillingConfig();
  if (!url || !sharedSecret) {
    return {
      status: 503,
      data: {
        message: "Laravel Billing API belum dikonfigurasi pada backend Express."
      }
    };
  }

  const targetUrl = `${url}${path.startsWith("/") ? path : `/${path}`}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = {
      Accept: "application/json",
      ...signBridgeHeaders(user, sharedSecret)
    };
    const options = {
      method: method.toUpperCase(),
      headers,
      signal: controller.signal
    };

    if (body !== undefined && options.method !== "GET" && options.method !== "HEAD") {
      headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(body);
    }

    const response = await fetch(targetUrl, options);
    const text = await response.text();
    let parsed;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { message: "Respons Billing API tidak valid." };
    }

    return {
      status: response.status,
      data: parsed
    };
  } catch (error) {
    if (error?.name === "AbortError") {
      return {
        status: 504,
        data: { message: "Timeout menghubungi Laravel Billing API." }
      };
    }
    return {
      status: 502,
      data: { message: "Gagal terhubung ke Laravel Billing API." }
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBillingPdf(user, invoiceId) {
  const { url, sharedSecret, timeoutMs } = getBillingConfig();
  if (!url || !sharedSecret) {
    return {
      status: 503,
      data: { message: "Laravel Billing API belum dikonfigurasi pada backend Express." }
    };
  }

  const safeId = encodeURIComponent(String(invoiceId));
  const targetUrl = `${url}/api/billing/invoices/${safeId}/pdf`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(targetUrl, {
      method: "GET",
      headers: {
        Accept: "application/pdf",
        ...signBridgeHeaders(user, sharedSecret)
      },
      signal: controller.signal
    });

    if (!response.ok) {
      const text = await response.text();
      let parsed;
      try {
        parsed = text ? JSON.parse(text) : { message: "Gagal mengunduh PDF invoice." };
      } catch {
        parsed = { message: "Gagal mengunduh PDF invoice." };
      }
      return { status: response.status, data: parsed };
    }

    const arrayBuffer = await response.arrayBuffer();
    return {
      status: 200,
      buffer: Buffer.from(arrayBuffer),
      contentType: response.headers.get("content-type") || "application/pdf",
      contentDisposition:
        response.headers.get("content-disposition") || `attachment; filename="invoice-${safeId}.pdf"`
    };
  } catch (error) {
    if (error?.name === "AbortError") {
      return {
        status: 504,
        data: { message: "Timeout mengunduh PDF dari Laravel Billing API." }
      };
    }
    return {
      status: 502,
      data: { message: "Gagal terhubung ke Laravel Billing API." }
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  isBillingConfigured,
  signBridgeHeaders,
  requestBillingApi,
  fetchBillingPdf
};
