"use strict";

const searchForm = document.querySelector("#nearby-search");
const locationInput = document.querySelector("#location");
const serviceSelect = document.querySelector("#service");
const vehicleSelect = document.querySelector("#vehicle-type");
const searchMessage = document.querySelector("#search-message");
const locateButton = document.querySelector("#use-location");
const searchButton = searchForm.querySelector(".search-button");
const resultsSection = document.querySelector("#search-results");
const resultsTitle = document.querySelector("#results-title");
const placeResults = document.querySelector("#place-results");
const mapElement = document.querySelector("#local-map");
const mapFallback = document.querySelector("#map-fallback");
const menuToggle = document.querySelector(".menu-toggle");
const siteNav = document.querySelector("#site-nav");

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

document.querySelector("#year").textContent = new Date().getFullYear();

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
