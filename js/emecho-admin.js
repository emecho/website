"use strict";

const isLoopbackHost = ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
const apiUrl = (window.EMECHO_API_URL ||
  (isLoopbackHost ? "http://127.0.0.1:3000" : window.location.origin)).replace(/\/+$/, "");
if (!isLoopbackHost && !/^https:\/\//i.test(apiUrl)) {
  throw new Error("Configure EMECHO_API_URL with an HTTPS production API endpoint.");
}
const signinView = document.querySelector("#signin-view");
const dashboardView = document.querySelector("#dashboard-view");
const signinForm = document.querySelector("#signin-form");
const message = document.querySelector("#admin-message");
const identity = document.querySelector("#admin-identity");
const logoutButton = document.querySelector("#logout-button");
const tokenKey = "emecho-admin-token";
let sessionToken = sessionStorage.getItem(tokenKey) || "";
let dashboardData;

function showMessage(text, isError) {
  message.textContent = text;
  message.classList.toggle("error", Boolean(isError));
  message.hidden = !text;
}

function setSignedIn(user) {
  signinView.hidden = true;
  dashboardView.hidden = false;
  logoutButton.hidden = false;
  identity.textContent = `${user.name} · ${user.isSuperuser ? "Superuser" : "Administrator"}`;
}

function setSignedOut() {
  sessionToken = "";
  sessionStorage.removeItem(tokenKey);
  signinView.hidden = false;
  dashboardView.hidden = true;
  logoutButton.hidden = true;
  identity.textContent = "";
}

async function api(path, options) {
  const requestOptions = { ...options, headers: { ...(options && options.headers) } };
  if (isLoopbackHost) {
    requestOptions.headers["X-Emecho-Dev-Role"] = "admin";
  }
  if (sessionToken) requestOptions.headers.Authorization = `Bearer ${sessionToken}`;
  if (requestOptions.body && typeof requestOptions.body !== "string") {
    requestOptions.headers["Content-Type"] = "application/json";
    requestOptions.body = JSON.stringify(requestOptions.body);
  }
  const response = await fetch(`${apiUrl}${path}`, requestOptions);
  const contentType = response.headers.get("content-type") || "";
  const body = contentType.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) {
    if (response.status === 401) setSignedOut();
    throw new Error(body && body.error ? body.error : `Request failed (${response.status}).`);
  }
  return body;
}

function makeCell(value, secondary) {
  const cell = document.createElement("td");
  if (value instanceof Node) {
    cell.append(value);
  } else if (value && typeof value === "object") {
    const strong = document.createElement("strong");
    strong.textContent = value.title || "";
    cell.append(strong);
    if (value.detail) {
      const small = document.createElement("small");
      small.textContent = value.detail;
      cell.append(small);
    }
    if (value.more) {
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "Full record";
      const pre = document.createElement("pre");
      pre.textContent = JSON.stringify(value.more, null, 2);
      details.append(summary, pre);
      cell.append(details);
    }
  } else {
    cell.textContent = value == null ? "—" : String(value);
  }
  if (secondary) {
    const small = document.createElement("small");
    small.textContent = secondary;
    cell.append(small);
  }
  return cell;
}

function makeBadge(value) {
  const badge = document.createElement("span");
  badge.className = `badge ${String(value || "").toLowerCase().replace(/[^a-z0-9_-]/g, "_")}`;
  badge.textContent = String(value || "unknown").replace(/_/g, " ");
  return badge;
}

function makeAction(label, action, id, variant) {
  const button = document.createElement("button");
  button.className = `button small ${variant || "secondary"}`;
  button.type = "button";
  button.dataset.action = action;
  button.dataset.id = id;
  button.textContent = label;
  return button;
}

function renderRows(id, rows, emptyLabel) {
  const body = document.querySelector(`#${id}`);
  if (!body) return null;
  body.replaceChildren();
  if (!rows.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = body.closest("table")?.querySelectorAll("thead th").length || 1;
    cell.className = "empty";
    cell.textContent = emptyLabel || "No records to display.";
    row.append(cell);
    body.append(row);
    return body;
  }
  rows.forEach((row) => body.append(row));
  return body;
}

function makeRow(cells) {
  const row = document.createElement("tr");
  cells.forEach((cell) => row.append(cell));
  return row;
}

function displayDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function normalizedLabel(value) {
  return String(value || "").trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function listedValues(garage, fields) {
  for (const field of fields) {
    if (Array.isArray(garage[field]) && garage[field].length) {
      return garage[field].filter((value) => String(value || "").trim());
    }
  }
  return [];
}

function renderNetworkInsights(data, included) {
  const completedStatuses = new Set(["completed", "delivered"]);
  const linkedRequests = new Map();
  data.requests.forEach((request) => {
    if (!request.garageId) return;
    if (!linkedRequests.has(request.garageId)) linkedRequests.set(request.garageId, []);
    linkedRequests.get(request.garageId).push(request);
  });
  const requestsById = new Map(data.requests.map((request) => [request.id, request]));
  const disputesByGarage = new Map();
  data.disputes.forEach((dispute) => {
    if (["resolved", "closed"].includes(normalizedLabel(dispute.status))) return;
    const request = requestsById.get(dispute.requestId);
    const garageId = dispute.garageId || request?.garageId;
    if (!garageId) return;
    disputesByGarage.set(garageId, (disputesByGarage.get(garageId) || 0) + 1);
  });

  renderRows("garage-quality-rows", data.garages.map((garage) => {
    const requests = linkedRequests.get(garage.id) || [];
    const completed = requests.filter((request) => completedStatuses.has(normalizedLabel(request.status))).length;
    const openDisputes = disputesByGarage.get(garage.id) || 0;
    let signal = !included.requests
      ? "Request data not included"
      : requests.length ? "Activity recorded" : "No linked request history";
    if (openDisputes) signal = `${openDisputes} open dispute${openDisputes === 1 ? "" : "s"} to review`;
    else if (!included.disputes) signal += " · dispute data not included";
    const share = requests.length ? `${Math.round((completed / requests.length) * 100)}%` : "—";
    return makeRow([
      makeCell(garage.name || garage.id),
      makeCell(included.requests ? requests.length : "—"),
      makeCell(included.requests ? completed : "—"),
      makeCell(included.requests ? share : "—"),
      makeCell(included.disputes ? openDisputes : "—"),
      makeCell(signal),
    ]);
  }), included.garages ? "No garage records available for operational signals." : "Garage data not included in this response.");

  const approvedGarages = data.garages.filter((garage) => normalizedLabel(garage.status) === "approved");
  const serviceGroups = new Map();
  data.requests.forEach((request) => {
    const label = String(request.service || "").trim() || "Service not specified";
    const key = normalizedLabel(label);
    const group = serviceGroups.get(key) || { label, count: 0 };
    group.count += 1;
    serviceGroups.set(key, group);
  });
  const serviceCapabilityDataAvailable = approvedGarages.some((garage) =>
    listedValues(garage, ["serviceTypes", "services", "capabilities"]).length > 0);
  renderRows("service-demand-rows", Array.from(serviceGroups.values())
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map((group) => {
      const matches = approvedGarages.filter((garage) =>
        listedValues(garage, ["serviceTypes", "services", "capabilities"])
          .some((value) => normalizedLabel(value) === normalizedLabel(group.label))).length;
      const coverageText = !included.garages || !approvedGarages.length
        ? "—"
        : serviceCapabilityDataAvailable ? String(matches) : "Not listed";
      const signal = !included.garages
        ? "Garage data not included"
        : !approvedGarages.length
          ? "No approved garages"
          : !serviceCapabilityDataAvailable
            ? "Capability data not listed"
        : matches ? "Listed coverage" : "No listed match";
      return makeRow([
        makeCell(group.label),
        makeCell(group.count),
        makeCell(coverageText),
        makeCell(signal),
      ]);
    }), included.requests ? "No service requests available." : "Request data not included in this response.");

  const vehicleGroups = new Map();
  data.requests.forEach((request) => {
    const explicitType = String(request.vehicleType || "").trim();
    const label = String(explicitType || request.vehicle || "").trim() || "Vehicle not specified";
    const key = `${normalizedLabel(label)}|${explicitType ? "typed" : "label"}`;
    const group = vehicleGroups.get(key) || { label, type: explicitType, count: 0 };
    group.count += 1;
    vehicleGroups.set(key, group);
  });
  const vehicleCapabilityDataAvailable = approvedGarages.some((garage) => listedValues(garage, ["vehicleTypes"]).length > 0);
  renderRows("vehicle-demand-rows", Array.from(vehicleGroups.values())
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map((group) => {
      const comparable = Boolean(group.type);
      const matches = comparable ? approvedGarages.filter((garage) =>
        listedValues(garage, ["vehicleTypes"])
          .some((value) => normalizedLabel(value) === normalizedLabel(group.type))).length : 0;
      const coverageText = !comparable
        ? "Not comparable"
        : !included.garages || !approvedGarages.length
          ? "—"
          : vehicleCapabilityDataAvailable ? String(matches) : "Not listed";
      const signal = !comparable
        ? "Request has no vehicle type"
        : !included.garages
          ? "Garage data not included"
          : !approvedGarages.length
            ? "No approved garages"
        : !vehicleCapabilityDataAvailable
          ? "Capability data not listed"
          : matches ? "Listed coverage" : "No listed match";
      return makeRow([
        makeCell(group.label),
        makeCell(group.count),
        makeCell(coverageText),
        makeCell(signal),
      ]);
    }), included.requests ? "No vehicle requests available." : "Request data not included in this response.");
}

function makeRecordDetails(label, record) {
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = label;
  details.append(summary);
  if (!record || typeof record !== "object") {
    const text = document.createElement("p");
    text.textContent = record == null ? "No additional record returned." : String(record);
    details.append(text);
    return details;
  }
  const list = document.createElement("dl");
  Object.entries(record).forEach(([key, value]) => {
    if (/token|password|secret|credential/i.test(key) || value == null || value === "") return;
    const term = document.createElement("dt");
    term.textContent = key;
    const description = document.createElement("dd");
    description.textContent = typeof value === "object" ? JSON.stringify(value, null, 2) : String(value);
    list.append(term, description);
  });
  details.append(list);
  return details;
}

function renderStats(analytics) {
  const labels = [
    ["Registered garages", analytics.garages],
    ["Pending accreditation", analytics.pendingGarages],
    ["Active requests", analytics.activeRequests],
    ["Open disputes", analytics.openDisputes],
    ["Active warranties", analytics.activeWarranties],
    ["Open warranty claims", analytics.openWarrantyClaims],
    ["Active workshop jobs", analytics.activeJobs],
    ["Completed requests", analytics.completedRequests],
    ["Low-stock parts", analytics.lowStockParts],
    ["Paid revenue", `₹${Number(analytics.paidRevenue || 0).toLocaleString("en-IN")}`],
  ];
  const stats = document.querySelector("#stats");
  if (!stats) return;
  stats.replaceChildren();
  labels.forEach(([label, value]) => {
    const card = document.createElement("article");
    card.className = "stat";
    const title = document.createElement("span");
    title.textContent = label;
    const metric = document.createElement("strong");
    metric.textContent = value == null ? "0" : String(value);
    card.append(title, metric);
    stats.append(card);
  });
}

function renderDashboard(data) {
  const included = {
    garages: Array.isArray(data.garages),
    requests: Array.isArray(data.requests),
    disputes: Array.isArray(data.disputes),
  };
  data = {
    ...data,
    garages: data.garages || [],
    users: data.users || [],
    requests: data.requests || [],
    jobs: data.jobs || [],
    parts: data.parts || [],
    inventory: data.inventory || [],
    inventoryMovements: data.inventoryMovements || [],
    orders: data.orders || [],
    customers: data.customers || [],
    fleetVehicles: data.fleetVehicles || [],
    chatThreads: data.chatThreads || [],
    disputes: data.disputes || [],
    warranties: data.warranties || [],
    warrantyClaims: data.warrantyClaims || [],
    auditLog: data.auditLog || [],
  };
  dashboardData = data;
  const garageById = new Map(data.garages.map((garage) => [garage.id, garage]));
  const usersById = new Map(data.users.map((user) => [user.id, user]));
  renderStats(data.analytics);
  renderNetworkInsights(data, included);

  renderRows("request-rows", data.requests.map((request) => makeRow([
    makeCell({ title: `${request.id} · ${request.customerName || "Customer"}`, detail: `${request.phone || "No phone"} · ${request.email || "No email"}`, more: request }),
    makeCell({ title: request.vehicle || "Vehicle", detail: `${request.service || "Service"} · ${request.issue || "No issue details"}` }),
    makeCell(garageById.get(request.garageId)?.name || "Unassigned"),
    makeCell({ title: request.preferredDate || "Date not set", detail: request.preferredTime || "Time not set" }),
    makeCell(makeBadge(request.status)),
  ])), "No customer requests yet.");

  renderRows("garage-rows", data.garages.map((garage) => {
    const row = makeRow([
      makeCell({ title: garage.name, detail: garage.ownerName || "Owner details not provided", more: garage }),
      makeCell({ title: garage.phone || "No phone", detail: garage.email || "" }),
      makeCell(garage.address),
      makeCell({ title: (garage.vehicleTypes || []).join(", ") || "Not specified", detail: `Rating: ${garage.rating ?? "Not rated"} · Emergency: ${garage.emergencyAvailable ? "Available" : "Not listed"}`, more: garage }),
      makeCell(makeBadge(garage.status)),
    ]);
    const actions = document.createElement("td");
    const wrapper = document.createElement("div");
    wrapper.className = "row-actions";
    if (garage.status !== "approved") wrapper.append(makeAction("Approve", "garage-status", garage.id, ""));
    if (garage.status !== "suspended") wrapper.append(makeAction("Suspend", "garage-status", garage.id, "danger"));
    else wrapper.append(makeAction("Reinstate", "garage-status", garage.id, ""));
    actions.append(wrapper);
    row.append(actions);
    return row;
  }), "No registered garages yet.");

  renderRows("job-rows", data.jobs.map((job) => makeRow([
    makeCell({ title: job.id, detail: job.requestId || "Scheduled job", more: job }),
    makeCell({ title: job.customerName || "Customer", detail: `${job.vehicle || "Vehicle"} · ${job.plate || "No registration"}` }),
    makeCell(garageById.get(job.garageId)?.name || job.garageId),
    makeCell({ title: job.date || "Date not set", detail: job.time || "" }),
    makeCell({ title: job.technicianId || "Technician unassigned", detail: job.bayId || "Bay unassigned" }),
    makeCell(makeBadge(job.status)),
  ])), "No workshop jobs yet.");

  const partById = new Map(data.parts.map((part) => [part.id, part]));
  renderRows("part-rows", data.parts.map((part) => makeRow([
    makeCell({ title: part.name, detail: part.sku, more: part }),
    makeCell(part.barcode),
    makeCell(part.supplier),
    makeCell(part.minimum),
    makeCell(`₹${Number(part.price || 0).toLocaleString("en-IN")}`),
    makeCell(makeBadge(part.active === false ? "inactive" : "active")),
  ])), "No parts in the shared catalog.");

  renderRows("inventory-rows", (data.inventory || []).map((item) => makeRow([
    makeCell({ title: item.garageName || item.garageId, detail: item.garageId }),
    makeCell({ title: item.name, detail: `${item.sku} · ${item.barcode}` }),
    makeCell(item.stock),
    makeCell(item.reserved),
    makeCell(item.available),
    makeCell(item.minimum),
    makeCell(makeBadge(item.available <= item.minimum ? "low stock" : "in stock")),
  ])), "No garage inventory records.");

  renderRows("inventory-movement-rows", (data.inventoryMovements || []).map((movement) => {
    const part = partById.get(movement.partId);
    const garage = garageById.get(movement.garageId);
    const change = `${Number(movement.quantityDelta || 0) > 0 ? "+" : ""}${movement.quantityDelta || 0}` +
      (movement.reservedDelta ? ` · reserved ${movement.reservedDelta > 0 ? "+" : ""}${movement.reservedDelta}` : "");
    return makeRow([
      makeCell(displayDate(movement.createdAt)),
      makeCell(garage?.name || movement.garageId),
      makeCell({ title: part?.name || movement.partId, detail: part?.sku || "" }),
      makeCell(movement.type),
      makeCell(change),
      makeCell(movement.quantityAfter),
      makeCell(movement.referenceId),
      makeCell(usersById.get(movement.actorId)?.name || movement.actorId),
    ]);
  }), "No inventory movements recorded.");

  renderRows("order-rows", data.orders.map((order) => makeRow([
    makeCell({ title: order.id, more: order }),
    makeCell(garageById.get(order.garageId)?.name || order.garageId),
    makeCell(order.supplier),
    makeCell((order.items || []).map((item) => `${item.quantity} × ${item.name}`).join(", ") || "No line items"),
    makeCell(displayDate(order.createdAt)),
    makeCell(makeBadge(order.status)),
  ])), "No purchase orders yet.");

  renderRows("customer-rows", data.customers.map((customer) => {
    const customerRequests = data.requests.filter((item) => item.customerId === customer.id);
    const openRequests = customerRequests.filter((item) => !["completed", "delivered", "declined", "cancelled"].includes(item.status)).length;
    return makeRow([
      makeCell({ title: customer.name || "Customer", detail: customer.id, more: customer }),
      makeCell({ title: customer.phone || "No phone", detail: customer.email || "" }),
      makeCell((customer.vehicles || []).map((vehicle) => `${vehicle.name} · ${vehicle.plate}`).join(", ") || "No vehicles"),
      makeCell(openRequests),
    ]);
  }), "No customer profiles yet.");

  renderRows("fleet-rows", data.fleetVehicles.map((vehicle) => makeRow([
    makeCell({ title: vehicle.name, detail: vehicle.plate, more: vehicle }),
    makeCell(usersById.get(vehicle.ownerId)?.name || vehicle.ownerId),
    makeCell(vehicle.type),
    makeCell(vehicle.nextServiceAt),
    makeCell(makeBadge(vehicle.status)),
  ])), "No fleet vehicles registered.");

  const requestById = new Map(data.requests.map((request) => [request.id, request]));
  renderRows("conversation-rows", data.chatThreads.map((thread) => {
    const messages = thread.messages || [];
    const latest = messages[messages.length - 1];
    const serviceRequest = requestById.get(thread.requestId);
    return makeRow([
      makeCell({ title: thread.requestId, detail: serviceRequest?.customerName || "Customer", more: thread }),
      makeCell(messages.map((item) => item.senderName || item.sender).filter(Boolean).join(", ") || "No participants"),
      makeCell(latest ? `${latest.senderName || latest.sender}: ${latest.text}` : "No messages"),
      makeCell(displayDate(latest?.at || thread.createdAt)),
      makeCell({ title: `${messages.length} message(s)`, more: messages }),
    ]);
  }), "No conversations yet.");

  renderRows("user-rows", data.users.map((user) => {
    const linked = user.garageId
      ? garageById.get(user.garageId)?.name || user.garageId
      : user.customerId || "—";
    const row = makeRow([
      makeCell({ title: user.name, detail: user.id, more: user }),
      makeCell(user.email || user.username),
      makeCell(makeBadge(user.isSuperuser ? "superuser" : user.role)),
      makeCell(linked),
      makeCell(displayDate(user.createdAt)),
      makeCell(makeBadge(user.disabled ? "disabled" : "active")),
    ]);
    const action = document.createElement("td");
    const actionButtons = document.createElement("div");
    actionButtons.className = "row-actions";
    if (user.role === "admin" && !user.isSuperuser) {
      actionButtons.append(makeAction("Make superuser", "promote-superuser", user.id, ""));
    }
    if (user.id !== currentUser.id) {
      actionButtons.append(makeAction(user.disabled ? "Enable" : "Disable", "user-status", user.id, user.disabled ? "" : "danger"));
    } else if (user.isSuperuser) {
      actionButtons.append(document.createTextNode("Signed in"));
    } else if (user.role !== "admin") {
      actionButtons.append(document.createTextNode("Signed in"));
    }
    action.append(actionButtons);
    row.append(action);
    return row;
  }), "No user accounts yet.");

  renderRows("dispute-rows", data.disputes.map((dispute) => {
    const request = requestById.get(dispute.requestId);
    const evidence = document.createElement("div");
    evidence.className = "evidence-stack";
    evidence.append(makeRecordDetails("Dispute record", dispute));
    const row = makeRow([
      makeCell({ title: dispute.id, detail: displayDate(dispute.createdAt) }),
      makeCell({ title: dispute.requestId || "No linked request ID", detail: request ? `${request.vehicle || request.vehicleType || "Vehicle not specified"} · ${request.service || "Service not specified"} · ${request.status || "Status not specified"}` : "Request context unavailable" }),
      makeCell(dispute.customerName),
      makeCell(dispute.reason),
      makeCell(displayDate(dispute.createdAt)),
      makeCell(makeBadge(dispute.status)),
    ]);
    row.cells[0].append(evidence);
    if (request) row.cells[1].append(makeRecordDetails("Review request details", request));
    const actions = document.createElement("td");
    if (!["resolved", "closed"].includes(normalizedLabel(dispute.status))) {
      const prepare = makeAction("Record decision", "prepare-dispute", dispute.id, "");
      const form = document.createElement("div");
      form.className = "decision-form";
      form.hidden = true;
      const label = document.createElement("label");
      label.className = "decision-entry";
      const labelText = document.createElement("span");
      labelText.textContent = "Decision note (required)";
      const textarea = document.createElement("textarea");
      textarea.className = "decision-note";
      textarea.rows = 3;
      textarea.required = true;
      textarea.maxLength = 1000;
      textarea.placeholder = "Summarize the administrative decision using the evidence reviewed.";
      label.append(labelText, textarea);
      form.append(label, makeAction("Resolve with decision", "resolve-dispute", dispute.id, ""));
      actions.append(prepare, form);
    } else {
      actions.textContent = dispute.resolution || "Decision recorded";
    }
    row.append(actions);
    return row;
  }), "No customer disputes.");

  const warrantyById = new Map(data.warranties.map((warranty) => [warranty.id, warranty]));
  renderRows("warranty-claim-rows", data.warrantyClaims.map((claim) => {
    const warranty = warrantyById.get(claim.warrantyId);
    const serviceRequest = requestById.get(claim.requestId);
    const garage = garageById.get(claim.garageId);
    const lastNote = claim.reviewNote || claim.timeline?.slice(-1)[0]?.note || "No review note yet.";
    return makeRow([
      makeCell({
        title: claim.id,
        detail: warranty
          ? `${warranty.coverageType.replace(/_/g, " ")} · expires ${displayDate(warranty.expiresAt)}`
          : claim.warrantyId,
      }),
      makeCell({
        title: claim.requestId,
        detail: serviceRequest ? `${serviceRequest.vehicle} · ${serviceRequest.service}` : claim.vehicle,
      }),
      makeCell(claim.customerName || "Customer"),
      makeCell(garage?.name || claim.garageId),
      makeCell({ title: claim.description, detail: lastNote }),
      makeCell(displayDate(claim.createdAt)),
      makeCell(makeBadge(claim.status)),
    ]);
  }), "No service warranty claims.");

  const auditRows = [...data.auditLog].reverse().map((entry) => makeRow([
    makeCell({ title: displayDate(entry.at), more: entry }),
    makeCell(usersById.get(entry.actor)?.name || entry.actor),
    makeCell(entry.action),
    makeCell(entry.target),
  ]));
  renderRows("audit-rows", auditRows, "No audit events recorded.");
}

let currentUser = null;
async function loadDashboard() {
  showMessage("Loading operations data…", false);
  const page = document.body.dataset.adminPage || "overview";
  const data = await api(`/api/admin/overview?page=${encodeURIComponent(page)}`);
  renderDashboard(data);
  showMessage("", false);
}

async function authenticate() {
  if (!sessionToken) {
    try {
      const session = await api("/api/auth/dev-session?role=admin");
      sessionToken = session.token;
      sessionStorage.setItem(tokenKey, sessionToken);
    } catch (error) {
      return false;
    }
  }
  try {
    const user = await api("/api/auth/me");
    if (user.role !== "admin") {
      throw new Error("This console is restricted to Emecho administrators.");
    }
    currentUser = user;
    setSignedIn(user);
    await loadDashboard();
    return true;
  } catch (error) {
    setSignedOut();
    if (error.message !== "Authentication required.") showMessage(error.message, true);
    return false;
  }
}

signinForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = signinForm.querySelector("button[type=submit]");
  submit.disabled = true;
  showMessage("Verifying account…", false);
  try {
    const formData = new FormData(signinForm);
    const result = await api("/api/auth/login", {
      method: "POST",
      body: {
        identifier: formData.get("identifier"),
        password: formData.get("password"),
      },
    });
    if (result.user.role !== "admin") {
      await api("/api/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${result.token}` },
      });
      throw new Error("This account does not have administrator access.");
    }
    sessionToken = result.token;
    sessionStorage.setItem(tokenKey, sessionToken);
    currentUser = result.user;
    signinForm.reset();
    setSignedIn(result.user);
    await loadDashboard();
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    submit.disabled = false;
  }
});

logoutButton.addEventListener("click", async () => {
  try {
    if (sessionToken) await api("/api/auth/logout", { method: "POST" });
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    setSignedOut();
  }
});

document.querySelector("#refresh-button").addEventListener("click", () => {
  loadDashboard().catch((error) => showMessage(error.message, true));
});

dashboardView.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  try {
    if (button.dataset.export) {
      const response = await fetch(`${apiUrl}/api/admin/export/${button.dataset.export}`, {
        headers: {
          Authorization: `Bearer ${sessionToken}`,
          ...(window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1"
            ? { "X-Emecho-Dev-Role": "admin" }
            : {}),
        },
      });
      if (!response.ok) throw new Error(`Export failed (${response.status}).`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${button.dataset.export}-emecho.csv`;
      link.click();
      URL.revokeObjectURL(url);
      return;
    }
    const { action, id } = button.dataset;
    if (action === "prepare-dispute") {
      const row = button.closest("tr");
      const form = row.querySelector(".decision-form");
      form.hidden = !form.hidden;
      button.textContent = form.hidden ? "Record decision" : "Cancel decision";
      if (!form.hidden) form.querySelector("textarea").focus();
      return;
    } else if (action === "garage-status") {
      const garage = dashboardData.garages.find((item) => item.id === id);
      const status = garage.status === "approved" ? "suspended" : "approved";
      await api(`/api/admin/garages/${encodeURIComponent(id)}/status`, { method: "PATCH", body: { status } });
      showMessage(`${garage.name} is now ${status}.`, false);
    } else if (action === "resolve-dispute") {
      const decision = button.closest("tr").querySelector(".decision-note").value.trim();
      if (!decision) {
        showMessage("Add a decision note before resolving this dispute.", true);
        button.closest("tr").querySelector(".decision-note").focus();
        return;
      }
      await api(`/api/admin/disputes/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: { status: "resolved", resolution: decision },
      });
      showMessage(`${id} has been resolved and the decision note recorded.`, false);
    } else if (action === "promote-superuser") {
      const user = dashboardData.users.find((item) => item.id === id);
      const username = user.username || "Emecho";
      await api(`/api/admin/users/${encodeURIComponent(id)}/superuser`, {
        method: "PATCH",
        body: { isSuperuser: true, username },
      });
      showMessage(`${username} can now sign in as a superuser.`, false);
    } else if (action === "user-status") {
      const user = dashboardData.users.find((item) => item.id === id);
      const status = user.disabled ? "active" : "disabled";
      await api(`/api/admin/users/${encodeURIComponent(id)}/status`, { method: "PATCH", body: { status } });
      showMessage(`${user.email} access is ${status}.`, false);
    } else {
      return;
    }
    await loadDashboard();
  } catch (error) {
    showMessage(error.message, true);
  }
});

const currentPage = document.body.dataset.adminPage || "overview";
document.querySelectorAll(".sidebar a[data-page]").forEach((link) => {
  link.classList.toggle("active", link.dataset.page === currentPage);
});

authenticate().catch((error) => showMessage(error.message, true));
