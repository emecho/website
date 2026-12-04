"use strict";

const searchForm = document.querySelector("#nearby-search");
const locationInput = document.querySelector("#location");
const serviceSelect = document.querySelector("#service");
const vehicleSelect = document.querySelector("#vehicle-type");
const searchMessage = document.querySelector("#search-message");
const locateButton = document.querySelector("#use-location");
const searchButton = searchForm.querySelector(".search-button");
const accountButton = document.querySelector("#account-button");
const accountDialog = document.querySelector("#account-dialog");
const accountForm = document.querySelector("#account-form");
const accountMessage = document.querySelector("#account-message");
const accountNameField = document.querySelector("#account-name-field");
const accountPasswordHelp = document.querySelector("#account-password-help");
const accountSubmit = document.querySelector("#account-submit");
const resultsSection = document.querySelector("#search-results");
const resultsTitle = document.querySelector("#results-title");
const placeResults = document.querySelector("#place-results");
const mapElement = document.querySelector("#local-map");
const mapFallback = document.querySelector("#map-fallback");
const menuToggle = document.querySelector(".menu-toggle");
const siteNav = document.querySelector("#site-nav");
const requestDialog = document.querySelector("#service-request-dialog");
const requestForm = document.querySelector("#service-request-form");
const requestMessage = document.querySelector("#request-message");
const requestBusiness = document.querySelector("#request-business");
const submitRequestButton = document.querySelector("#submit-request");
const customerPortal = document.querySelector("#customer-portal");
const customerPortalMessage = document.querySelector("#customer-portal-message");
const customerRequestList = document.querySelector("#customer-request-list");
const customerVehicleForm = document.querySelector("#customer-vehicle-form");
const customerVehicleList = document.querySelector("#customer-vehicle-list");
const customerVehicleMessage = document.querySelector("#customer-vehicle-message");
const saveCustomerVehicleButton = document.querySelector("#save-customer-vehicle");
const cancelCustomerVehicleEditButton = document.querySelector("#cancel-customer-vehicle-edit");

const searchRadius = 8000;
const serviceLabels = {
  repair: "garages and repair shops",
  roadside: "roadside assistance and mechanics",
  service: "vehicle service centers",
  parts: "auto parts shops",
  electronics: "automotive electronics shops",
  charging: "EV charging stations"
};
const vehicleLabels = {
  all: "all vehicle types",
  two_wheelers: "motorcycles and scooters",
  cars: "cars and SUVs",
  electric: "electric vehicles",
  light_commercial: "vans and pickups",
  heavy_commercial: "trucks and buses",
  agricultural: "tractors and farm machinery"
};
let map;
let markers = [];
let lastGeocodedQuery = "";
let lastGeocodedLocation;
let lastGeocodeTime = 0;
let lastNearbyKey = "";
let lastNearbyPlaces;
let mapAssetsRequested = false;
let mapStylesheetLoaded = false;
let activeMapSearch;
const isLoopbackHost = ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
const emechoApiUrl = (window.EMECHO_API_URL ||
  (isLoopbackHost ? "http://127.0.0.1:3000" : window.location.origin)).replace(/\/+$/, "");
if (!isLoopbackHost && !/^https:\/\//i.test(emechoApiUrl)) {
  throw new Error("Configure EMECHO_API_URL with an HTTPS production API endpoint.");
}
const customerTokenKey = "emecho-customer-token";
let customerUser = null;
let customerVehicles = [];
let pendingFleetVehicle = null;
let customerAuthMode = "login";
let serviceRequestPendingAuth = false;

document.querySelector("#year").textContent = new Date().getFullYear();

async function customerApi(path, options) {
  const requestOptions = { ...options, headers: { ...(options && options.headers) } };
  if (["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)) {
    requestOptions.headers["X-Emecho-Dev-Role"] = "customer";
  }
  const token = sessionStorage.getItem(customerTokenKey);
  if (token) requestOptions.headers.Authorization = `Bearer ${token}`;
  if (requestOptions.body && typeof requestOptions.body !== "string") {
    requestOptions.headers["Content-Type"] = "application/json";
    requestOptions.body = JSON.stringify(requestOptions.body);
  }
  const response = await fetch(`${emechoApiUrl}${path}`, requestOptions);
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      sessionStorage.removeItem(customerTokenKey);
      customerUser = null;
      updateCustomerAccount();
    }
    const error = new Error(data.error || `Request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function openAccountDialog(mode, notice) {
  setCustomerAuthMode(mode || "login");
  accountMessage.textContent = notice || "";
  if (typeof accountDialog.showModal === "function") accountDialog.showModal();
  else accountDialog.setAttribute("open", "");
}

function setCustomerAuthMode(mode) {
  customerAuthMode = mode;
  const registering = mode === "register";
  accountNameField.hidden = !registering;
  accountNameField.querySelector("input").required = registering;
  accountPasswordHelp.hidden = !registering;
  accountForm.elements.password.autocomplete = registering ? "new-password" : "current-password";
  accountForm.elements.password.minLength = registering ? 12 : 1;
  accountSubmit.textContent = registering ? "Create account" : "Sign in";
  accountForm.querySelectorAll("[data-auth-mode]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.authMode === mode);
  });
}

function updateCustomerAccount() {
  if (customerUser) {
    accountButton.textContent = "My garage";
    accountButton.setAttribute("aria-label", `View vehicles and service requests for ${customerUser.name}`);
    accountForm.elements.name.value = customerUser.name || "";
    accountForm.elements.email.value = customerUser.email || "";
    requestForm.elements.customerName.value = customerUser.name || "";
    requestForm.elements.email.value = customerUser.email || "";
  } else {
    accountButton.textContent = "Customer sign in";
    accountButton.removeAttribute("aria-label");
    customerPortal.hidden = true;
    customerRequestList.replaceChildren();
    customerVehicleList.replaceChildren();
    customerVehicles = [];
    resetCustomerVehicleForm();
  }
  customerPortal.hidden = !customerUser;
}

function statusLabel(status) {
  const labels = {
    new: "Request received",
    accepted: "Garage accepted",
    declined: "Garage declined",
    quoted: "Quote ready",
    approved: "Quote approved",
    scheduled: "Scheduled",
    in_progress: "Repair in progress",
    parts_needed: "Waiting for parts",
    awaiting_payment: "Payment pending",
    completed: "Completed",
    delivered: "Delivered",
    cancelled: "Cancelled",
  };
  return labels[status] || status || "Status unavailable";
}

function appendRequestTimeline(parent, entries) {
  const timeline = document.createElement("ol");
  timeline.className = "tracking-timeline";
  (entries || []).forEach((item) => {
    const entry = document.createElement("li");
    const label = document.createElement("strong");
    label.textContent = statusLabel(item.status) || item.label;
    const time = document.createElement("span");
    const date = new Date(item.at);
    time.textContent = Number.isNaN(date.getTime()) ? String(item.at || "") : date.toLocaleString();
    entry.append(label, time);
    timeline.append(entry);
  });
  parent.append(timeline);
}

async function loadCustomerConversation(request, panel) {
  panel.replaceChildren();
  const heading = document.createElement("h4");
  heading.textContent = "Conversation with your workshop";
  const messages = document.createElement("div");
  messages.className = "customer-chat-messages";
  const loading = document.createElement("p");
  loading.className = "customer-chat-note";
  loading.textContent = "Loading messages…";
  panel.append(heading, messages, loading);
  try {
    const thread = await customerApi(`/api/chat/${encodeURIComponent(request.id)}`);
    const updatedThread = await customerApi(`/api/chat/${encodeURIComponent(request.id)}/read`, {
      method: "PATCH",
    });
    const visibleMessages = updatedThread.messages || thread.messages || [];
    messages.replaceChildren();
    if (!visibleMessages.length) {
      const empty = document.createElement("p");
      empty.className = "customer-chat-note";
      empty.textContent = "No messages yet. Send a note to your workshop.";
      messages.append(empty);
    }
    visibleMessages.forEach((item) => {
      const message = document.createElement("article");
      message.className = "customer-chat-message";
      const sender = document.createElement("strong");
      sender.textContent = item.sender === "customer" ? "You" : item.senderName || "Emecho workshop";
      const date = document.createElement("time");
      const sentAt = new Date(item.at);
      date.textContent = Number.isNaN(sentAt.getTime()) ? "" : sentAt.toLocaleString();
      const text = document.createElement("p");
      text.textContent = item.text || "";
      message.append(sender, date, text);
      messages.append(message);
    });
    const note = document.createElement("p");
    note.className = "customer-chat-note";
    note.textContent = "";
    const form = document.createElement("form");
    form.className = "customer-chat-form";
    const input = document.createElement("input");
    input.name = "message";
    input.maxLength = 2000;
    input.required = true;
    input.placeholder = "Write a message to the workshop";
    input.setAttribute("aria-label", "Message to the workshop");
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "button button-accent";
    submit.textContent = "Send";
    form.append(input, submit);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      submit.disabled = true;
      note.textContent = "Sending message…";
      try {
        await customerApi(`/api/chat/${encodeURIComponent(request.id)}/messages`, {
          method: "POST",
          body: { text },
        });
        await loadCustomerConversation(request, panel);
      } catch (error) {
        note.textContent = error.message || "Could not send this message.";
      } finally {
        submit.disabled = false;
      }
    });
    loading.remove();
    panel.append(note, form);
    messages.scrollTop = messages.scrollHeight;
  } catch (error) {
    loading.textContent = error.message || "Could not load this conversation.";
  }
}

function renderCustomerRequest(request) {
  const card = document.createElement("article");
  card.className = "customer-request-card";
  const title = document.createElement("h3");
  title.textContent = `${request.id} · ${statusLabel(request.status)}`;
  const summary = document.createElement("p");
  summary.textContent = `${request.vehicle || "Vehicle"} · ${request.service || "Service"} · ${request.issue || "No issue details"}`;
  const date = document.createElement("p");
  date.textContent = `Requested ${request.createdAt ? new Date(request.createdAt).toLocaleString() : "date unavailable"}${request.preferredDate ? ` · Preferred ${request.preferredDate} ${request.preferredTime || ""}` : ""}`;
  card.append(title, summary, date);
  appendRequestTimeline(card, request.timeline);
  const actions = document.createElement("div");
  actions.className = "request-actions";
  const tracking = document.createElement("button");
  tracking.type = "button";
  tracking.className = "button button-secondary";
  tracking.textContent = "View quote & invoice";
  tracking.addEventListener("click", () => {
    document.querySelector("#tracking-id").value = request.id;
    trackingForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    document.querySelector("#track-request").scrollIntoView({ behavior: "smooth" });
  });
  const conversationPanel = document.createElement("div");
  conversationPanel.className = "customer-chat";
  conversationPanel.hidden = true;
  const messageButton = document.createElement("button");
  messageButton.type = "button";
  messageButton.className = "button button-accent";
  messageButton.textContent = "Message garage";
  messageButton.disabled = !request.garageId || ["declined", "cancelled"].includes(request.status);
  messageButton.addEventListener("click", async () => {
    conversationPanel.hidden = false;
    messageButton.disabled = true;
    await loadCustomerConversation(request, conversationPanel);
    messageButton.disabled = false;
  });
  actions.append(tracking, messageButton);
  if (request.status === "declined" && !request.garageId && !request.invoice) {
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "button button-accent";
    retry.textContent = "Try another garage";
    retry.addEventListener("click", async () => {
      retry.disabled = true;
      customerPortalMessage.textContent = "Sharing your request with the garage network…";
      try {
        await customerApi(`/api/requests/${encodeURIComponent(request.id)}/reopen`, { method: "POST", body: {} });
        await loadCustomerRequests();
        customerPortalMessage.textContent = "Your request is back with the network. Another garage can accept it without you re-entering the details.";
      } catch (error) {
        customerPortalMessage.textContent = error.message || "Could not resend this request.";
        retry.disabled = false;
      }
    });
    actions.append(retry);
    const retryNote = document.createElement("p");
    retryNote.className = "customer-chat-note";
    retryNote.textContent = "Resend this same request to the garage network and keep its existing history.";
    card.append(retryNote);
  }
  card.append(actions, conversationPanel);
  if (!request.garageId) {
    const note = document.createElement("p");
    note.className = "customer-chat-note";
    note.textContent = "Messaging becomes available after a garage accepts your request.";
    card.append(note);
  }
  return card;
}

async function loadCustomerRequests() {
  if (!customerUser) return;
  customerPortal.hidden = false;
  customerPortalMessage.textContent = "Loading your requests…";
  try {
    const requests = await customerApi("/api/requests");
    if (!customerUser) return;
    customerRequestList.replaceChildren();
    if (!requests.length) {
      const empty = document.createElement("p");
      empty.className = "customer-chat-note";
      empty.textContent = "You have not raised a service request yet. Your requests will appear here.";
      customerRequestList.append(empty);
    } else {
      requests.forEach((request) => customerRequestList.append(renderCustomerRequest(request)));
    }
    customerPortalMessage.textContent = requests.length
      ? `${requests.length} service request${requests.length === 1 ? "" : "s"}`
      : "";
  } catch (error) {
    customerPortalMessage.textContent = error.message || "Could not load your service requests.";
  }
}

function resetCustomerVehicleForm() {
  if (!customerVehicleForm) return;
  customerVehicleForm.reset();
  customerVehicleForm.elements.vehicleId.value = "";
  customerVehicleForm.elements.odometer.value = "0";
  saveCustomerVehicleButton.textContent = "Add vehicle";
  cancelCustomerVehicleEditButton.hidden = true;
}

function renderCustomerVehicle(vehicle) {
  const card = document.createElement("article");
  card.className = "customer-vehicle-card";
  const title = document.createElement("h4");
  title.textContent = `${vehicle.name} · ${vehicle.plate}`;
  const currentMileage = document.createElement("p");
  currentMileage.textContent = `Current odometer: ${Number(vehicle.odometer || 0).toLocaleString()} km`;
  const reminder = document.createElement("span");
  const reminderStatus = vehicle.serviceReminder && vehicle.serviceReminder.status || "not_scheduled";
  reminder.className = `vehicle-reminder${reminderStatus === "due" ? " is-due" : reminderStatus === "upcoming" ? " is-upcoming" : ""}`;
  const reminderLabels = {
    due: "Service due",
    upcoming: "Service coming up",
    scheduled: "Reminder scheduled",
    not_scheduled: "No reminder set",
  };
  reminder.textContent = reminderLabels[reminderStatus] || reminderLabels.not_scheduled;
  card.append(title, currentMileage, reminder);
  if (vehicle.nextServiceAt) {
    const date = document.createElement("p");
    date.textContent = `Next service date: ${new Date(`${vehicle.nextServiceAt}T00:00:00`).toLocaleDateString()}`;
    card.append(date);
  }
  if (vehicle.nextServiceOdometer !== null && vehicle.nextServiceOdometer !== undefined) {
    const mileage = document.createElement("p");
    mileage.textContent = `Next service at: ${Number(vehicle.nextServiceOdometer).toLocaleString()} km`;
    card.append(mileage);
  }
  const history = document.createElement("div");
  history.className = "vehicle-history";
  const historyTitle = document.createElement("strong");
  historyTitle.textContent = "Recent service history";
  history.append(historyTitle);
  const entries = Array.isArray(vehicle.serviceHistory) ? vehicle.serviceHistory.slice(0, 3) : [];
  if (!entries.length) {
    const empty = document.createElement("p");
    empty.textContent = "Completed Emecho services for this vehicle will appear here.";
    history.append(empty);
  } else {
    entries.forEach((entry) => {
      const line = document.createElement("p");
      const date = new Date(entry.completedAt);
      line.textContent = `${entry.service || entry.issue || "Workshop service"} · ${Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString()}${entry.odometer == null ? "" : ` · ${Number(entry.odometer).toLocaleString()} km`}`;
      history.append(line);
    });
  }
  card.append(history);
  const actions = document.createElement("div");
  actions.className = "request-actions";
  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "button button-secondary";
  edit.textContent = "Update vehicle";
  edit.addEventListener("click", () => {
    customerVehicleForm.elements.vehicleId.value = vehicle.id;
    customerVehicleForm.elements.name.value = vehicle.name || "";
    customerVehicleForm.elements.plate.value = vehicle.plate || "";
    customerVehicleForm.elements.type.value = vehicle.type || "cars";
    customerVehicleForm.elements.odometer.value = String(vehicle.odometer || 0);
    customerVehicleForm.elements.nextServiceAt.value = vehicle.nextServiceAt || "";
    customerVehicleForm.elements.nextServiceOdometer.value = vehicle.nextServiceOdometer == null ? "" : String(vehicle.nextServiceOdometer);
    saveCustomerVehicleButton.textContent = "Save vehicle";
    cancelCustomerVehicleEditButton.hidden = false;
    customerVehicleForm.scrollIntoView({ behavior: "smooth", block: "center" });
    customerVehicleForm.elements.name.focus();
  });
  const book = document.createElement("button");
  book.type = "button";
  book.className = "button button-accent";
  book.textContent = "Find service";
  book.addEventListener("click", () => {
    pendingFleetVehicle = vehicle;
    serviceSelect.value = "service";
    vehicleSelect.value = vehicle.type;
    searchMessage.textContent = `Selected ${vehicle.name}. Enter your location to find a compatible service.`;
    document.querySelector("#find-help").scrollIntoView({ behavior: "smooth" });
    locationInput.focus({ preventScroll: true });
  });
  actions.append(edit, book);
  card.append(actions);
  return card;
}

async function loadCustomerVehicles() {
  if (!customerUser) return;
  customerVehicleMessage.textContent = "Loading your vehicles…";
  try {
    customerVehicles = await customerApi("/api/fleet");
    if (!customerUser) return;
    customerVehicleList.replaceChildren();
    if (!customerVehicles.length) {
      const empty = document.createElement("p");
      empty.className = "customer-chat-note";
      empty.textContent = "Add a vehicle to keep its service history and upcoming maintenance in one place.";
      customerVehicleList.append(empty);
    } else {
      customerVehicles.forEach((vehicle) => customerVehicleList.append(renderCustomerVehicle(vehicle)));
    }
    customerVehicleMessage.textContent = "";
  } catch (error) {
    customerVehicleMessage.textContent = error.message || "Could not load your saved vehicles.";
  }
}

customerVehicleForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(customerVehicleForm);
  const vehicleId = String(formData.get("vehicleId") || "");
  const payload = {
    name: String(formData.get("name") || "").trim(),
    plate: String(formData.get("plate") || "").trim(),
    type: String(formData.get("type") || "cars"),
    odometer: Number(formData.get("odometer")),
    nextServiceAt: String(formData.get("nextServiceAt") || "") || null,
    nextServiceOdometer: String(formData.get("nextServiceOdometer") || "") === ""
      ? null
      : Number(formData.get("nextServiceOdometer")),
  };
  saveCustomerVehicleButton.disabled = true;
  customerVehicleMessage.textContent = vehicleId ? "Updating vehicle…" : "Saving vehicle…";
  try {
    await customerApi(vehicleId ? `/api/fleet/${encodeURIComponent(vehicleId)}` : "/api/fleet", {
      method: vehicleId ? "PATCH" : "POST",
      body: payload,
    });
    resetCustomerVehicleForm();
    await loadCustomerVehicles();
  } catch (error) {
    customerVehicleMessage.textContent = error.message || "Could not save this vehicle.";
  } finally {
    saveCustomerVehicleButton.disabled = false;
  }
});

cancelCustomerVehicleEditButton.addEventListener("click", resetCustomerVehicleForm);

async function signOutCustomer() {
  try {
    await customerApi("/api/auth/logout", { method: "POST" });
  } catch (error) {
    customerPortalMessage.textContent = error.message || "Could not revoke the session.";
  } finally {
    sessionStorage.removeItem(customerTokenKey);
    customerUser = null;
    pendingFleetVehicle = null;
    updateCustomerAccount();
  }
}

async function restoreCustomerSession() {
  let token = sessionStorage.getItem(customerTokenKey);
  if (!token) {
    try {
      const session = await customerApi("/api/auth/dev-session?role=customer");
      token = session.token;
      sessionStorage.setItem(customerTokenKey, token);
      customerUser = session.user;
      updateCustomerAccount();
      await Promise.all([loadCustomerRequests(), loadCustomerVehicles()]);
      return;
    } catch (error) {
      return;
    }
  }
  try {
    const user = await customerApi("/api/auth/me");
    if (user.role !== "customer") throw new Error("This is not a customer account.");
    customerUser = user;
    updateCustomerAccount();
    await Promise.all([loadCustomerRequests(), loadCustomerVehicles()]);
  } catch (error) {
    sessionStorage.removeItem(customerTokenKey);
    customerUser = null;
    updateCustomerAccount();
  }
}

accountButton.addEventListener("click", async () => {
  if (!customerUser) {
    openAccountDialog("login");
    return;
  }
  customerPortal.scrollIntoView({ behavior: "smooth" });
  await Promise.all([loadCustomerRequests(), loadCustomerVehicles()]);
});

document.querySelector("#refresh-customer-requests").addEventListener("click", () =>
  Promise.all([loadCustomerRequests(), loadCustomerVehicles()])
);
document.querySelector("#customer-signout").addEventListener("click", signOutCustomer);

document.querySelectorAll("[data-auth-mode]").forEach((button) => {
  button.addEventListener("click", () => {
    accountMessage.textContent = "";
    setCustomerAuthMode(button.dataset.authMode);
  });
});
document.querySelector("#close-account-dialog").addEventListener("click", () => accountDialog.close());
document.querySelector("#cancel-account").addEventListener("click", () => accountDialog.close());

accountForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(accountForm);
  accountSubmit.disabled = true;
  accountMessage.textContent = customerAuthMode === "register" ? "Creating your account…" : "Signing you in…";
  try {
    const session = await customerApi(customerAuthMode === "register" ? "/api/auth/register" : "/api/auth/login", {
      method: "POST",
      body: {
        name: formData.get("name"),
        email: formData.get("email"),
        password: formData.get("password"),
      },
    });
    if (session.user.role !== "customer") {
      await customerApi("/api/auth/logout", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.token}` },
      });
      throw new Error("Use the appropriate Emecho application for this account.");
    }
    sessionStorage.setItem(customerTokenKey, session.token);
    customerUser = session.user;
    updateCustomerAccount();
    await Promise.all([loadCustomerRequests(), loadCustomerVehicles()]);
    accountMessage.textContent = "";
    accountForm.reset();
    accountDialog.close();
    if (serviceRequestPendingAuth) {
      serviceRequestPendingAuth = false;
      requestForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    }
  } catch (error) {
    accountMessage.textContent = error.message || "Could not authenticate your account.";
    accountMessage.classList.add("error");
  } finally {
    accountSubmit.disabled = false;
  }
});

restoreCustomerSession();

function loadMapAssets() {
  if (window.L || mapAssetsRequested) {
    return;
  }
  mapAssetsRequested = true;

  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
  stylesheet.integrity = "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";
  stylesheet.crossOrigin = "anonymous";
  stylesheet.addEventListener("load", () => {
    mapStylesheetLoaded = true;
    refreshMap();
  }, { once: true });
  document.head.append(stylesheet);

  const script = document.createElement("script");
  script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
  script.integrity = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";
  script.crossOrigin = "anonymous";
  script.async = true;
  script.addEventListener("load", refreshMap, { once: true });
  document.head.append(script);
}

document.querySelectorAll("[data-service]").forEach((card) => {
  card.addEventListener("click", () => {
    serviceSelect.value = card.dataset.service;
  });
});

document.querySelectorAll("[data-vehicle-type]").forEach((card) => {
  card.addEventListener("click", () => {
    vehicleSelect.value = card.dataset.vehicleType;
  });
});

function setMessage(message, isError) {
  searchMessage.textContent = message;
  searchMessage.classList.toggle("error", Boolean(isError));
}

async function fetchJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) {
      throw new Error(`The OpenStreetMap service is temporarily unavailable (HTTP ${response.status}). Please try again later.`);
    }
    return await response.json();
  } finally {
    window.clearTimeout(timeout);
  }
}

async function geocodeLocation(query) {
  const coordinates = query.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (coordinates) {
    const lat = Number(coordinates[1]);
    const lon = Number(coordinates[2]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return { lat, lon, displayName: "your current location" };
    }
    throw new Error("Enter valid coordinates or a town, city, or area.");
  }

  const now = Date.now();
  if (query === lastGeocodedQuery && lastGeocodedLocation) {
    return lastGeocodedLocation;
  }
  if (now - lastGeocodeTime < 1100) {
    await new Promise((resolve) => window.setTimeout(resolve, 1100 - (now - lastGeocodeTime)));
  }
  lastGeocodeTime = Date.now();

  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  url.searchParams.set("q", query);
  const locations = await fetchJson(url, { headers: { Accept: "application/json" } }, 12000);
  if (!locations.length) {
    throw new Error("We couldn’t find that location. Try a nearby town, city, or area.");
  }

  lastGeocodedQuery = query;
  lastGeocodedLocation = {
    lat: Number(locations[0].lat),
    lon: Number(locations[0].lon),
    displayName: locations[0].display_name
  };
  return lastGeocodedLocation;
}

function buildOverpassQuery(lat, lon, service) {
  if (service === "charging") {
    return `[out:json][timeout:20];nwr["amenity"="charging_station"](around:${searchRadius},${lat},${lon});out center tags 60;`;
  }

  return `[out:json][timeout:20];(
    nwr["shop"~"^(car_repair|car_parts|car_accessories|car_wash|tyres|motorcycle|motorcycle_repair|motorcycle_parts|truck|truck_repair|truck_parts|tractor|agricultural_machinery|vehicle|vehicle_repair|trailer)$"](around:${searchRadius},${lat},${lon});
    nwr["amenity"="car_repair"](around:${searchRadius},${lat},${lon});
    nwr["amenity"="vehicle_inspection"](around:${searchRadius},${lat},${lon});
    nwr["amenity"="charging_station"](around:${searchRadius},${lat},${lon});
    nwr["craft"="car_mechanic"](around:${searchRadius},${lat},${lon});
    nwr["craft"="mechanic"](around:${searchRadius},${lat},${lon});
    nwr["service"="towing"](around:${searchRadius},${lat},${lon});
    nwr["service"="tyres"](around:${searchRadius},${lat},${lon});
    nwr["shop"="electronics"]["motor_vehicle"="yes"](around:${searchRadius},${lat},${lon});
  );out center tags 60;`;
}

async function findNearbyPlaces(location, service, vehicleType) {
  const query = buildOverpassQuery(location.lat.toFixed(5), location.lon.toFixed(5), service);
  const cacheKey = `${service}:${vehicleType}:${query}`;
  if (cacheKey === lastNearbyKey && lastNearbyPlaces) {
    return lastNearbyPlaces;
  }
  const data = await fetchJson(
    "https://overpass-api.de/api/interpreter",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: `data=${encodeURIComponent(query)}`
    },
    30000
  );
  if (!Array.isArray(data.elements)) {
    throw new Error("OpenStreetMap returned an unexpected response. Please try again.");
  }
  const places = data.elements
    .map((element) => {
      const tags = element.tags || {};
      const position = element.type === "node" ? element : element.center;
      if (!position || !Number.isFinite(position.lat) || !Number.isFinite(position.lon)) {
        return null;
      }
      return { id: `${element.type}-${element.id}`, tags, lat: position.lat, lon: position.lon };
    })
    .filter((place) => place && matchesService(place.tags, service) && matchesVehicleType(place.tags, vehicleType))
    .map((place) => ({
      ...place,
      distance: distanceInMeters(location.lat, location.lon, place.lat, place.lon)
    }))
    .sort((a, b) => a.distance - b.distance);
  lastNearbyKey = cacheKey;
  lastNearbyPlaces = places;
  return places;
}

function matchesService(tags, service) {
  const shop = tags.shop || "";
  const isRepairShop = ["car_repair", "motorcycle_repair", "truck_repair", "vehicle_repair"].includes(shop)
    || tags.amenity === "vehicle_repair"
    || tags.amenity === "car_repair"
    || tags.craft === "car_mechanic"
    || tags.craft === "mechanic"
    || tags.service === "towing"
    || tags.service === "tyres";

  if (service === "parts") {
    return ["car_parts", "car_accessories", "motorcycle", "motorcycle_parts", "truck_parts", "tractor", "agricultural_machinery", "vehicle", "tyres"].includes(shop);
  }
  if (service === "electronics") {
    return shop === "electronics" && tags["motor_vehicle"] === "yes"
      || shop === "car_parts" && /electr|battery/i.test(tags["car_parts"] || "");
  }
  if (service === "service") {
    return isRepairShop || shop === "car_wash" || tags.amenity === "vehicle_inspection";
  }
  if (service === "charging") {
    return tags.amenity === "charging_station";
  }
  return isRepairShop;
}

function inferVehicleType(tags) {
  const shop = tags.shop || "";
  const specificShops = {
    motorcycle: "two_wheelers",
    motorcycle_repair: "two_wheelers",
    motorcycle_parts: "two_wheelers",
    truck: "heavy_commercial",
    truck_repair: "heavy_commercial",
    truck_parts: "heavy_commercial",
    tractor: "agricultural",
    agricultural_machinery: "agricultural",
    car_parts: "cars",
    car_accessories: "cars",
    car_wash: "cars"
  };
  if (specificShops[shop]) {
    return specificShops[shop];
  }
  if (tags.amenity === "charging_station" || tags["vehicle:propulsion"] === "electric") {
    return "electric";
  }

  const details = [
    tags.vehicle,
    tags.vehicles,
    tags["service:vehicle"],
    tags["vehicle:class"],
    tags.name,
    tags.description
  ].filter(Boolean).join(" ").toLowerCase();

  if (/motorcycle|motorbike|moped|scooter|two.wheeler/.test(details)) {
    return "two_wheelers";
  }
  if (/electric|hybrid|\bev\b|charging.station/.test(details)) {
    return "electric";
  }
  if (/tractor|agricultur|farm.machine|combine|harvester/.test(details)) {
    return "agricultural";
  }
  if (/truck|lorry|bus|coach|heavy.vehicle|hgv|trailer/.test(details)) {
    return "heavy_commercial";
  }
  if (/van|pickup|pick.up|light.commercial|delivery.vehicle/.test(details)) {
    return "light_commercial";
  }
  if (/car|motorcar|suv|passenger.vehicle|taxi/.test(details)) {
    return "cars";
  }
  return null;
}

function matchesVehicleType(tags, vehicleType) {
  if (vehicleType === "all") {
    return true;
  }
  const listedType = inferVehicleType(tags);
  return listedType === null || listedType === vehicleType;
}

function distanceInMeters(lat1, lon1, lat2, lon2) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const latitudeDelta = radians(lat2 - lat1);
  const longitudeDelta = radians(lon2 - lon1);
  const value = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function formatDistance(meters) {
  return meters < 1000 ? `${Math.round(meters)} m away` : `${(meters / 1000).toFixed(1)} km away`;
}

function formatAddress(tags) {
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  return [
    street,
    tags["addr:suburb"] || tags["addr:city"] || tags["addr:town"],
    tags["addr:postcode"]
  ].filter(Boolean).join(", ");
}

function addPlaceText(parent, tagName, className, text) {
  if (!text) {
    return;
  }
  const element = document.createElement(tagName);
  element.className = className;
  element.textContent = text;
  parent.append(element);
}

function addMarker(place, label) {
  const popup = document.createElement("div");
  addPlaceText(popup, "strong", "", label);
  const address = formatAddress(place.tags);
  addPlaceText(popup, "p", "", address || formatDistance(place.distance));
  const marker = window.L.marker([place.lat, place.lon]).addTo(map).bindPopup(popup);
  marker.placeId = place.id;
  markers.push(marker);
  return marker;
}

function initializeMap(location, places) {
  if (!window.L || !mapStylesheetLoaded) {
    mapElement.hidden = true;
    mapFallback.hidden = false;
    return;
  }

  mapElement.hidden = false;
  mapFallback.hidden = true;
  if (!map) {
    map = window.L.map(mapElement, { scrollWheelZoom: false });
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>'
    }).addTo(map);
  }

  markers.forEach((marker) => marker.remove());
  markers = [];
  const bounds = window.L.latLngBounds([[location.lat, location.lon]]);
  places.forEach((place) => {
    const name = place.tags.name || place.tags["name:en"] || "Unnamed auto service";
    const marker = addMarker(place, name);
    bounds.extend(marker.getLatLng());
  });
  map.setView([location.lat, location.lon], places.length ? 13 : 12);
  if (places.length) {
    map.fitBounds(bounds.pad(0.15), { maxZoom: 15 });
  }
  window.setTimeout(() => map.invalidateSize(), 0);
}

function refreshMap() {
  if (activeMapSearch && !resultsSection.hidden && window.L && mapStylesheetLoaded) {
    initializeMap(activeMapSearch.location, activeMapSearch.places);
  }
}

function renderPlaces(places, location, service) {
  placeResults.replaceChildren();
  activeMapSearch = { location, places };
  if (!places.length) {
    addPlaceText(placeResults, "p", "empty-results", `No ${serviceLabels[service]} were found in the mapped area within 8 km. Try a nearby location or another service.`);
    initializeMap(location, places);
    return;
  }

  places.forEach((place) => {
    const name = place.tags.name || place.tags["name:en"] || "Unnamed auto service";
    const card = document.createElement("article");
    card.className = "place-card";
    const selectButton = document.createElement("button");
    selectButton.type = "button";
    selectButton.className = "place-card-button";
    selectButton.setAttribute("aria-label", `${name}, ${formatDistance(place.distance)}. Show on map`);
    addPlaceText(selectButton, "span", "place-category", serviceLabels[service]);
    addPlaceText(selectButton, "strong", "place-name", name);
    addPlaceText(selectButton, "span", "place-distance", formatDistance(place.distance));
    const listedType = inferVehicleType(place.tags);
    addPlaceText(selectButton, "span", "place-vehicle", listedType ? `Vehicle tag: ${vehicleLabels[listedType]}` : "Vehicle compatibility not listed");
    const address = formatAddress(place.tags);
    addPlaceText(selectButton, "span", "place-address", address);
    addPlaceText(selectButton, "span", "place-hours", place.tags.opening_hours ? `Listed hours: ${place.tags.opening_hours}` : "Opening hours not listed");
    if (place.tags.phone || place.tags["contact:phone"]) {
      const phone = document.createElement("a");
      phone.className = "place-phone";
      phone.href = `tel:${(place.tags.phone || place.tags["contact:phone"]).replace(/[^\d+]/g, "")}`;
      phone.textContent = place.tags.phone || place.tags["contact:phone"];
      card.append(phone);
    }
    const requestButton = document.createElement("button");
    requestButton.type = "button";
    requestButton.className = "place-request-button";
    requestButton.textContent = "Request service";
    requestButton.addEventListener("click", () => openServiceRequest(name, place, location, service));
    card.append(requestButton);
    selectButton.addEventListener("click", () => {
      const marker = markers.find((item) => item.placeId === place.id);
      if (marker) {
        map.setView(marker.getLatLng(), 16);
        marker.openPopup();
      }
    });
    card.prepend(selectButton);
    placeResults.append(card);
  });

  initializeMap(location, places);
}

function openServiceRequest(name, place, location, service) {
  if (!requestDialog) {
    return;
  }
  requestForm.classList.remove("is-success");
  document.querySelector("#request-success").hidden = true;
  requestBusiness.textContent = name;
  document.querySelector("#request-location").value = `${location.displayName || location.lat + ", " + location.lon}`;
  document.querySelector("#request-service").value = service;
  const vehicleType = vehicleSelect.value;
  const requestVehicleType = document.querySelector("#request-vehicle-type");
  if ([...requestVehicleType.options].some((option) => option.value === vehicleType)) {
    requestVehicleType.value = vehicleType;
  }
  requestMessage.textContent = "";
  requestForm.reset();
  requestForm.elements.customerName.value = customerUser ? customerUser.name || "" : "";
  requestForm.elements.email.value = customerUser ? customerUser.email || "" : "";
  document.querySelector("#request-location").value = `${location.displayName || location.lat + ", " + location.lon}`;
  document.querySelector("#request-service").value = service;
  document.querySelector("#request-vehicle-type").value = vehicleType === "all" ? "cars" : vehicleType;
  if (pendingFleetVehicle) {
    requestForm.elements.vehicle.value = pendingFleetVehicle.name;
    requestForm.elements.plate.value = pendingFleetVehicle.plate;
    requestForm.elements.vehicleType.value = pendingFleetVehicle.type;
    requestForm.elements.vehicleId.value = pendingFleetVehicle.id;
    requestForm.elements.odometer.value = pendingFleetVehicle.odometer || "";
    pendingFleetVehicle = null;
  }
  const today = new Date();
  const dateValue = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0")
  ].join("-");
  requestForm.elements.preferredDate.value = dateValue;
  requestForm.elements.preferredTime.value = "14:30";
  if (typeof requestDialog.showModal === "function") {
    requestDialog.showModal();
  } else {
    requestDialog.setAttribute("open", "");
  }
}

async function submitServiceRequest(event) {
  event.preventDefault();
  if (!sessionStorage.getItem(customerTokenKey)) {
    serviceRequestPendingAuth = true;
    requestMessage.textContent = "Sign in or create a customer account before sending a service request.";
    openAccountDialog("login", "Your service request will be sent after you sign in.");
    return;
  }
  const formData = new FormData(requestForm);
  const payload = {
    garageId: null,
    customerName: formData.get("customerName"),
    phone: formData.get("phone"),
    email: formData.get("email"),
    vehicle: formData.get("vehicle"),
    plate: formData.get("plate"),
    vehicleId: formData.get("vehicleId"),
    odometer: formData.get("odometer"),
    vehicleType: formData.get("vehicleType"),
    preferredDate: formData.get("preferredDate"),
    preferredTime: formData.get("preferredTime"),
    issue: formData.get("issue"),
    location: formData.get("location"),
    service: formData.get("service")
  };

  submitRequestButton.disabled = true;
  requestMessage.textContent = "Sending request…";
  try {
    const result = await customerApi("/api/requests", {
      method: "POST",
      body: payload
    });
    const statusLabels = {
      new: "Request received",
      accepted: "Garage accepted",
      quoted: "Quote ready",
      approved: "Quote approved",
      scheduled: "Scheduled",
      in_progress: "Repair in progress",
      parts_needed: "Waiting for parts",
      awaiting_payment: "Payment pending",
      completed: "Completed",
      delivered: "Delivered"
    };
    const timeline = result.timeline.map((item) => {
      const date = new Date(item.at);
      const entry = document.createElement("li");
      const title = document.createElement("strong");
      title.textContent = statusLabels[item.status] || item.label;
      const time = document.createElement("span");
      time.textContent = date.toLocaleString();
      entry.append(title, time);
      return entry;
    });
    document.querySelector("#request-success-id").textContent = result.id;
    document.querySelector("#request-success-timeline").replaceChildren(...timeline);
    document.querySelector("#request-success").hidden = false;
    requestForm.classList.add("is-success");
    await Promise.all([loadCustomerRequests(), loadCustomerVehicles()]);
  } catch (error) {
    requestMessage.textContent = error.message || "Could not send the request.";
    if (error.status === 401) {
      serviceRequestPendingAuth = true;
      openAccountDialog("login", "Your session expired. Sign in again to send this request.");
    }
  } finally {
    submitRequestButton.disabled = false;
  }
}

requestForm.addEventListener("submit", submitServiceRequest);
document.querySelector("#close-request-dialog").addEventListener("click", () => requestDialog.close());
document.querySelector("#cancel-request").addEventListener("click", () => requestDialog.close());
document.querySelector("#close-request-success").addEventListener("click", () => requestDialog.close());
document.querySelector("#track-another-request").addEventListener("click", () => {
  requestDialog.close();
  document.querySelector("#track-request").scrollIntoView({ behavior: "smooth" });
  document.querySelector("#tracking-id").value = document.querySelector("#request-success-id").textContent;
});

const trackingForm = document.querySelector("#tracking-form");
const trackingMessage = document.querySelector("#tracking-message");
const trackingResult = document.querySelector("#tracking-result");

trackingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const trackingId = document.querySelector("#tracking-id").value.trim();
  trackingMessage.textContent = "Checking request…";
  trackingResult.hidden = true;
  try {
    const request = await customerApi(`/api/requests/${encodeURIComponent(trackingId)}`);
    const statusLabels = {
      new: "Request received",
      accepted: "Garage accepted",
      declined: "Garage declined",
      quoted: "Quote ready",
      approved: "Quote approved",
      scheduled: "Scheduled",
      in_progress: "Repair in progress",
      parts_needed: "Waiting for parts",
      awaiting_payment: "Payment pending",
      completed: "Completed",
      delivered: "Delivered",
      cancelled: "Cancelled"
    };
    trackingResult.replaceChildren();
    const title = document.createElement("h3");
    title.textContent = request.id;
    trackingResult.append(title);
    const status = document.createElement("p");
    const statusStrong = document.createElement("strong");
    statusStrong.textContent = "Current status: ";
    status.append(statusStrong, document.createTextNode(statusLabels[request.status] || request.status));
    trackingResult.append(status);
    const vehicleIssue = document.createElement("p");
    vehicleIssue.textContent = `${request.vehicle || "Vehicle"} · ${request.issue || "Service request"}`;
    trackingResult.append(vehicleIssue);
    if (request.quote) {
      const quote = document.createElement("p");
      quote.textContent = `Quote ${request.quote.id}: ₹${Number(request.quote.total).toLocaleString("en-IN")} · ${request.quote.status}`;
      trackingResult.append(quote);
    }
    if (request.invoice) {
      const invoice = document.createElement("p");
      invoice.textContent = `Invoice ${request.invoice.id}: ₹${Number(request.invoice.amount).toLocaleString("en-IN")} · ${request.invoice.paymentStatus}`;
      trackingResult.append(invoice);
    }
    const timeline = document.createElement("ol");
    timeline.className = "tracking-timeline";
    (request.timeline || []).forEach((item) => {
      const entry = document.createElement("li");
      const label = document.createElement("strong");
      label.textContent = statusLabels[item.status] || item.label;
      const time = document.createElement("span");
      time.textContent = new Date(item.at).toLocaleString();
      entry.append(label, time);
      timeline.append(entry);
    });
    trackingResult.append(timeline);
    trackingResult.hidden = false;
    trackingMessage.textContent = "Latest status loaded.";

    const actions = document.createElement("div");
    actions.className = "request-actions";
    const addAction = (label, path, body) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-accent";
      button.textContent = label;
      button.addEventListener("click", async () => {
        try {
          await customerApi(`/api/requests/${encodeURIComponent(request.id)}${path}`, {
            method: "PATCH",
            body,
          });
          trackingForm.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
        } catch (error) {
          trackingMessage.textContent = error.message || "Could not update this request.";
          if (error.status === 401) openAccountDialog("login", "Sign in with the customer account that raised this request.");
        }
      });
      actions.append(button);
    };
    if (sessionStorage.getItem(customerTokenKey) &&
      request.status === "quoted" && request.quote?.status === "awaiting_approval") {
      addAction("Approve quote", "/quote/approve", {});
    }
    if (sessionStorage.getItem(customerTokenKey) &&
      request.status === "awaiting_payment" && request.invoice?.paymentStatus === "pending") {
      addAction("Pay demo invoice", "/pay", { paymentMethod: "demo" });
    }
    if (actions.childElementCount) trackingResult.append(actions);
  } catch (error) {
    trackingMessage.textContent = error.message || "Could not track this request.";
  }
});

const garageRegistrationDialog = document.querySelector("#garage-registration-dialog");
const garageRegistrationForm = document.querySelector("#garage-registration-form");
const garageRegistrationMessage = document.querySelector("#garage-registration-message");

document.querySelector("#open-garage-registration").addEventListener("click", () => {
  if (typeof garageRegistrationDialog.showModal === "function") {
    garageRegistrationDialog.showModal();
  } else {
    garageRegistrationDialog.setAttribute("open", "");
  }
});
document.querySelector("#close-garage-registration").addEventListener("click", () => garageRegistrationDialog.close());
document.querySelector("#cancel-garage-registration").addEventListener("click", () => garageRegistrationDialog.close());

garageRegistrationForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(garageRegistrationForm);
  const payload = {
    name: formData.get("name"),
    ownerName: formData.get("ownerName"),
    phone: formData.get("phone"),
    email: formData.get("email"),
    address: formData.get("address"),
    technicians: Number(formData.get("technicians") || 1),
    bays: Number(formData.get("bays") || 1),
    startTime: formData.get("startTime"),
    endTime: formData.get("endTime"),
    emergencyAvailable: true,
    services: formData.getAll("services"),
  };
  garageRegistrationMessage.textContent = "Submitting for accreditation…";
  try {
    const response = await fetch(`${emechoApiUrl}/api/garages/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not submit garage registration.");
    garageRegistrationMessage.textContent = `Registration submitted. ${result.id} is pending admin approval.`;
    garageRegistrationForm.querySelector("button[type=submit]").disabled = true;
  } catch (error) {
    garageRegistrationMessage.textContent = error.message || "Could not submit garage registration.";
  }
});

searchForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = locationInput.value.trim();
  if (!query) {
    locationInput.focus();
    setMessage("Enter a town, city, or area to search nearby.", true);
    return;
  }

  searchButton.disabled = true;
  loadMapAssets();
  resultsSection.hidden = true;
  setMessage(`Searching OpenStreetMap for ${serviceLabels[serviceSelect.value]}…`);

  try {
    const location = await geocodeLocation(query);
    const service = serviceSelect.value;
    const vehicleType = vehicleSelect.value;
    const places = await findNearbyPlaces(location, service, vehicleType);
    const vehicleSuffix = vehicleType === "all" ? "" : ` · ${vehicleLabels[vehicleType]}`;
    resultsTitle.textContent = `${places.length} ${places.length === 1 ? "place" : "places"} near ${location.displayName.split(",")[0]}${vehicleSuffix}`;
    resultsSection.hidden = false;
    renderPlaces(places, location, service);
    const filterLabel = vehicleType === "all" ? "all vehicle types" : vehicleLabels[vehicleType];
    setMessage(`Showing mapped ${serviceLabels[service]} for ${filterLabel} within 8 km. Call to confirm fit and availability.`);
  } catch (error) {
    let message;
    if (error.name === "AbortError") {
      message = "The search took too long. OpenStreetMap did not respond in time; please try again.";
    } else if (error instanceof TypeError) {
      message = "Could not connect to OpenStreetMap services. Check your connection and try again.";
    } else {
      message = error.message || "We couldn’t load nearby listings. Please try again.";
    }
    setMessage(message, true);
    resultsSection.hidden = true;
  } finally {
    searchButton.disabled = false;
  }
});

locateButton.addEventListener("click", () => {
  if (!navigator.geolocation) {
    setMessage("Location sharing is not available in this browser. Enter your area instead.", true);
    return;
  }

  locateButton.disabled = true;
  setMessage("Finding your location…");
  navigator.geolocation.getCurrentPosition(
    (position) => {
      locationInput.value = `${position.coords.latitude}, ${position.coords.longitude}`;
      setMessage("Location added. Search nearby to explore OpenStreetMap listings.");
      locateButton.disabled = false;
      locationInput.focus();
    },
    (error) => {
      const message = error.code === error.PERMISSION_DENIED
        ? "Location access was declined. Enter your town or area to search instead."
        : "We couldn’t find your location. Enter your town or area to search instead.";
      setMessage(message, true);
      locateButton.disabled = false;
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
  );
});

menuToggle.addEventListener("click", () => {
  const isExpanded = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!isExpanded));
  siteNav.classList.toggle("is-open", !isExpanded);
});

siteNav.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    menuToggle.setAttribute("aria-expanded", "false");
    siteNav.classList.remove("is-open");
  });
});
