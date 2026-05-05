const BASE_WIDTH = 1200;
const BASE_HEIGHT = 800;
const STORAGE_KEY = "mapLocations";
const STORAGE_CONN_KEY = "mapConnections";

const MODES = {
  WALK: { label: "Jalan Kaki", speed: 5, cost: 0, color: "#2E86DE" },
  BUS: { label: "Bus", speed: 60, cost: 500, color: "#8E44AD" },
  TRAIN: { label: "Kereta", speed: 100, cost: 700, color: "#27AE60" }
};

const mapViewport = document.getElementById("mapViewport");
const mapContent = document.getElementById("mapContent");
const markersLayer = document.getElementById("markersLayer");
const connectionsLayer = document.getElementById("connectionsLayer");
const popup = document.getElementById("popup");
const popupBody = document.getElementById("popupBody");
const popupTitle = document.getElementById("popupTitle");
const locationList = document.getElementById("locationList");
const fromSelect = document.getElementById("fromSelect");
const toSelect = document.getElementById("toSelect");
const sortSelect = document.getElementById("sortSelect");
const findRouteBtn = document.getElementById("findRouteBtn");
const routeResults = document.getElementById("routeResults");
const statusText = document.getElementById("statusText");

let locations = [];
let connections = [];
let pendingFromId = null;
let mapTransform = { x: 0, y: 0, scale: 1 };
let isPanning = false;
let panStart = { x: 0, y: 0 };

function fitToViewport() {
  const rect = mapViewport.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const scale = Math.min(rect.width / BASE_WIDTH, rect.height / BASE_HEIGHT);
  mapTransform.scale = Math.min(2.5, Math.max(0.5, scale));
  mapTransform.x = (rect.width - BASE_WIDTH * mapTransform.scale) / 2;
  mapTransform.y = (rect.height - BASE_HEIGHT * mapTransform.scale) / 2;
  applyTransform();
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(locations));
  localStorage.setItem(STORAGE_CONN_KEY, JSON.stringify(connections));
}

function loadState() {
  const locRaw = localStorage.getItem(STORAGE_KEY);
  const conRaw = localStorage.getItem(STORAGE_CONN_KEY);
  locations = locRaw ? JSON.parse(locRaw) : [];
  connections = conRaw ? JSON.parse(conRaw) : [];
}

function setStatus(text) {
  statusText.textContent = text;
}

function applyTransform() {
  mapContent.style.transform = `translate(${mapTransform.x}px, ${mapTransform.y}px) scale(${mapTransform.scale})`;
}

function zoomAt(clientX, clientY, deltaScale) {
  const rect = mapViewport.getBoundingClientRect();
  const offsetX = clientX - rect.left;
  const offsetY = clientY - rect.top;
  const mapX = (offsetX - mapTransform.x) / mapTransform.scale;
  const mapY = (offsetY - mapTransform.y) / mapTransform.scale;

  const newScale = Math.min(2.5, Math.max(0.5, mapTransform.scale + deltaScale));
  mapTransform.x = offsetX - mapX * newScale;
  mapTransform.y = offsetY - mapY * newScale;
  mapTransform.scale = newScale;
  applyTransform();
}

function clientToMap(clientX, clientY) {
  const rect = mapViewport.getBoundingClientRect();
  const offsetX = clientX - rect.left;
  const offsetY = clientY - rect.top;
  return {
    x: (offsetX - mapTransform.x) / mapTransform.scale,
    y: (offsetY - mapTransform.y) / mapTransform.scale
  };
}

function openPopup(title, bodyBuilder) {
  popupTitle.textContent = title;
  popupBody.innerHTML = "";
  popupBody.appendChild(bodyBuilder());
  popup.classList.remove("hidden");
}

function closePopup() {
  popup.classList.add("hidden");
  popupBody.innerHTML = "";
}

function addLocation(name, x, y) {
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, message: "Nama lokasi tidak boleh kosong." };
  const exists = locations.some((loc) => loc.name === trimmed);
  if (exists) return { ok: false, message: "Nama lokasi sudah ada." };
  const location = { id: crypto.randomUUID(), name: trimmed, x, y };
  locations.push(location);
  saveState();
  renderAll();
  return { ok: true };
}

function removeLocation(id) {
  locations = locations.filter((loc) => loc.id !== id);
  connections = connections.filter((conn) => conn.from !== id && conn.to !== id);
  if (pendingFromId === id) pendingFromId = null;
  saveState();
  renderAll();
}

function addConnection(fromId, toId, modeKey, distance) {
  const pairKey = [fromId, toId].sort().join("|");
  const exists = connections.some(
    (conn) => conn.pairKey === pairKey && conn.mode === modeKey
  );
  if (exists) return { ok: false, message: "Moda sudah ada untuk pasangan ini." };
  const connection = {
    id: crypto.randomUUID(),
    from: fromId,
    to: toId,
    mode: modeKey,
    distance,
    pairKey
  };
  connections.push(connection);
  saveState();
  renderConnections();
  return { ok: true };
}

function renderLocations() {
  markersLayer.innerHTML = "";
  locationList.innerHTML = "";
  fromSelect.innerHTML = "<option value=\"\">Pilih lokasi</option>";
  toSelect.innerHTML = "<option value=\"\">Pilih lokasi</option>";

  locations.forEach((loc) => {
    const marker = document.createElement("div");
    marker.className = "marker";
    marker.style.left = `${loc.x}px`;
    marker.style.top = `${loc.y}px`;

    const title = document.createElement("div");
    title.className = "title";
    title.textContent = loc.name;

    const actions = document.createElement("div");
    actions.className = "actions";

    const connectBtn = document.createElement("button");
    connectBtn.textContent = "Hubungkan";
    connectBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      pendingFromId = loc.id;
      setStatus(`Pilih tujuan untuk ${loc.name}`);
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.textContent = "Hapus";
    deleteBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      removeLocation(loc.id);
    });

    actions.append(connectBtn, deleteBtn);
    marker.append(title, actions);

    marker.addEventListener("click", (event) => {
      event.stopPropagation();
      if (pendingFromId && pendingFromId !== loc.id) {
        openConnectPopup(pendingFromId, loc.id);
      }
    });

    markersLayer.appendChild(marker);

    const listItem = document.createElement("li");
    listItem.textContent = loc.name;
    locationList.appendChild(listItem);

    const option1 = document.createElement("option");
    option1.value = loc.id;
    option1.textContent = loc.name;
    fromSelect.appendChild(option1);

    const option2 = document.createElement("option");
    option2.value = loc.id;
    option2.textContent = loc.name;
    toSelect.appendChild(option2);
  });

  updateFindButton();
}

function renderConnections() {
  connectionsLayer.innerHTML = "";

  connections.forEach((conn) => {
    const from = locations.find((loc) => loc.id === conn.from);
    const to = locations.find((loc) => loc.id === conn.to);
    if (!from || !to) return;

    const mode = MODES[conn.mode];
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", from.x);
    line.setAttribute("y1", from.y);
    line.setAttribute("x2", to.x);
    line.setAttribute("y2", to.y);
    line.setAttribute("stroke", mode.color);
    line.setAttribute("stroke-width", "4");
    line.setAttribute("stroke-linecap", "round");
    connectionsLayer.appendChild(line);

    const midX = (from.x + to.x) / 2;
    const midY = (from.y + to.y) / 2;
    const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
    label.setAttribute("x", midX);
    label.setAttribute("y", midY);
    label.setAttribute("text-anchor", "middle");
    label.setAttribute("class", "connection-label");
    label.textContent = `${conn.distance} km`;
    connectionsLayer.appendChild(label);
  });
}

function renderAll() {
  renderLocations();
  renderConnections();
  renderRoutes();
}

function openLocationPopup(x, y) {
  openPopup("Tambah Lokasi", () => {
    const wrapper = document.createElement("div");
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "Nama lokasi";
    input.autofocus = true;

    const error = document.createElement("div");
    error.style.color = "#b91c1c";
    error.style.fontSize = "12px";
    error.style.marginTop = "4px";

    const actions = document.createElement("div");
    actions.className = "inline-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.textContent = "Batal";
    cancelBtn.addEventListener("click", closePopup);

    const saveBtn = document.createElement("button");
    saveBtn.textContent = "Simpan";
    saveBtn.className = "primary";

    function submit() {
      const result = addLocation(input.value, x, y);
      if (!result.ok) {
        error.textContent = result.message;
        return;
      }
      closePopup();
    }

    saveBtn.addEventListener("click", submit);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") submit();
    });

    actions.append(cancelBtn, saveBtn);
    wrapper.append(input, error, actions);
    return wrapper;
  });
}

function openConnectPopup(fromId, toId) {
  const from = locations.find((loc) => loc.id === fromId);
  const to = locations.find((loc) => loc.id === toId);
  if (!from || !to) return;

  openPopup(`Hubungkan ${from.name} → ${to.name}`, () => {
    const wrapper = document.createElement("div");

    const distanceField = document.createElement("div");
    distanceField.className = "field";
    const distanceLabel = document.createElement("label");
    distanceLabel.textContent = "Jarak (km)";
    const distanceInput = document.createElement("input");
    distanceInput.type = "number";
    distanceInput.min = "0.1";
    distanceInput.step = "0.1";
    distanceInput.value = "1";
    distanceField.append(distanceLabel, distanceInput);

    const modeField = document.createElement("div");
    modeField.className = "field";
    const modeLabel = document.createElement("label");
    modeLabel.textContent = "Moda";
    const modeSelect = document.createElement("select");
    Object.entries(MODES).forEach(([key, value]) => {
      const option = document.createElement("option");
      option.value = key;
      option.textContent = value.label;
      modeSelect.appendChild(option);
    });
    modeField.append(modeLabel, modeSelect);

    const error = document.createElement("div");
    error.style.color = "#b91c1c";
    error.style.fontSize = "12px";

    const actions = document.createElement("div");
    actions.className = "inline-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.textContent = "Batal";
    cancelBtn.addEventListener("click", () => {
      pendingFromId = null;
      setStatus("Siap");
      closePopup();
    });

    const saveBtn = document.createElement("button");
    saveBtn.textContent = "Simpan";
    saveBtn.className = "primary";

    function submit() {
      const distance = parseFloat(distanceInput.value);
      if (!Number.isFinite(distance) || distance <= 0) {
        error.textContent = "Jarak harus lebih besar dari 0.";
        return;
      }
      const result = addConnection(fromId, toId, modeSelect.value, distance);
      if (!result.ok) {
        error.textContent = result.message;
        return;
      }
      pendingFromId = null;
      setStatus("Siap");
      closePopup();
      renderRoutes();
    }

    saveBtn.addEventListener("click", submit);

    actions.append(cancelBtn, saveBtn);
    wrapper.append(distanceField, modeField, error, actions);
    return wrapper;
  });
}

function updateFindButton() {
  const valid = fromSelect.value && toSelect.value && fromSelect.value !== toSelect.value;
  findRouteBtn.disabled = !valid;
}

function buildRoutes(fromId, toId) {
  const routes = [];
  const getEdges = (a, b) =>
    connections.filter(
      (conn) =>
        (conn.from === a && conn.to === b) || (conn.from === b && conn.to === a)
    );

  getEdges(fromId, toId).forEach((edge) => routes.push([edge]));

  locations.forEach((mid) => {
    if (mid.id === fromId || mid.id === toId) return;
    const edges1 = getEdges(fromId, mid.id);
    const edges2 = getEdges(mid.id, toId);
    edges1.forEach((e1) => {
      edges2.forEach((e2) => {
        routes.push([e1, e2]);
      });
    });
  });

  return routes;
}

function summarizeRoute(edges, fromId, toId) {
  const names = [fromId];
  let totalDistance = 0;
  let totalCost = 0;
  let totalTime = 0;

  edges.forEach((edge) => {
    const mode = MODES[edge.mode];
    totalDistance += edge.distance;
    totalCost += edge.distance * mode.cost;
    totalTime += edge.distance / mode.speed;

    const nextId = edge.from === names[names.length - 1] ? edge.to : edge.from;
    names.push(nextId);
  });

  const pathNames = names.map((id) => locations.find((loc) => loc.id === id)?.name || "?");
  const modes = edges.map((edge) => MODES[edge.mode].label);

  return {
    pathNames,
    modes,
    totalDistance,
    totalCost,
    totalTime
  };
}

function renderRoutes() {
  routeResults.innerHTML = "";
  if (!fromSelect.value || !toSelect.value || fromSelect.value === toSelect.value) return;

  const rawRoutes = buildRoutes(fromSelect.value, toSelect.value);
  const summaries = rawRoutes.map((edges) => summarizeRoute(edges, fromSelect.value, toSelect.value));

  const sorted = [...summaries].sort((a, b) => {
    if (sortSelect.value === "cheapest") return a.totalCost - b.totalCost;
    return a.totalTime - b.totalTime;
  });

  sorted.slice(0, 5).forEach((route) => {
    const card = document.createElement("div");
    card.className = "result-card";

    const pathText = document.createElement("div");
    pathText.textContent = route.pathNames.join(" → ");

    const modeText = document.createElement("div");
    modeText.className = "meta";
    modeText.textContent = `Moda: ${route.modes.join(" + ")}`;

    const metaText = document.createElement("div");
    metaText.className = "meta";
    const hours = route.totalTime;
    const minutes = Math.round(hours * 60);
    metaText.textContent = `Jarak: ${route.totalDistance.toFixed(1)} km | Waktu: ${minutes} menit | Biaya: Rp${Math.round(route.totalCost).toLocaleString("id-ID")}`;

    card.append(pathText, modeText, metaText);
    routeResults.appendChild(card);
  });
}

mapViewport.addEventListener("dblclick", (event) => {
  const point = clientToMap(event.clientX, event.clientY);
  if (point.x < 0 || point.y < 0 || point.x > BASE_WIDTH || point.y > BASE_HEIGHT) return;
  openLocationPopup(point.x, point.y);
});

mapViewport.addEventListener("wheel", (event) => {
  if (!event.ctrlKey) return;
  event.preventDefault();
  const delta = event.deltaY > 0 ? -0.1 : 0.1;
  zoomAt(event.clientX, event.clientY, delta);
});

mapViewport.addEventListener("mousedown", (event) => {
  if (event.button !== 0) return;
  if (event.target.closest(".marker")) return;
  isPanning = true;
  panStart = { x: event.clientX - mapTransform.x, y: event.clientY - mapTransform.y };
  mapViewport.style.cursor = "grabbing";
});

window.addEventListener("mousemove", (event) => {
  if (!isPanning) return;
  mapTransform.x = event.clientX - panStart.x;
  mapTransform.y = event.clientY - panStart.y;
  applyTransform();
});

window.addEventListener("mouseup", () => {
  if (!isPanning) return;
  isPanning = false;
  mapViewport.style.cursor = "default";
});

window.addEventListener("resize", () => {
  fitToViewport();
});

popup.addEventListener("click", (event) => {
  if (event.target === popup) closePopup();
});

findRouteBtn.addEventListener("click", renderRoutes);
fromSelect.addEventListener("change", updateFindButton);
toSelect.addEventListener("change", updateFindButton);
sortSelect.addEventListener("change", renderRoutes);

const zoomInBtn = document.getElementById("zoomIn");
const zoomOutBtn = document.getElementById("zoomOut");

zoomInBtn.addEventListener("click", () => {
  const rect = mapViewport.getBoundingClientRect();
  zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, 0.1);
});

zoomOutBtn.addEventListener("click", () => {
  const rect = mapViewport.getBoundingClientRect();
  zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, -0.1);
});

loadState();
fitToViewport();
renderAll();
