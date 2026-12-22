const SUPABASE_URL = "https://vcoiyxautkmfjmfzwdsc.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_srCNbkl4nueUz5BxTpR0Uw_Gcwe0UuP";
const FUNCTION_NAME = "swift-processor";

const supabaseClient = supabase.createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
);

const map = L.map("map").setView([50.6, 4.65], 8);

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors"
}).addTo(map);

const markersLayer = L.layerGroup().addTo(map);
const form = document.getElementById("participant-form");
const consent = document.getElementById("consent");
const submitButton = document.getElementById("submit-button");
const message = document.getElementById("message");
const totalCount = document.getElementById("total-count");

function showMessage(text, type = "") {
  message.textContent = text;
  message.className = `message ${type}`;
}

function escapeHtml(value) {
  const element = document.createElement("div");
  element.textContent = String(value ?? "");
  return element.innerHTML;
}

function createMarkerIcon(count) {
  return L.divIcon({
    className: "",
    html: `<div class="city-marker">${count}</div>`,
    iconSize: [42, 42],
    iconAnchor: [21, 21]
  });
}

async function loadMap() {
  const { data, error } = await supabaseClient.rpc("marqueurs_carte");

  if (error) {
    console.error("Erreur de chargement de la carte :", error);
    totalCount.textContent = "Carte momentanément indisponible";
    return;
  }

  markersLayer.clearLayers();
  let total = 0;

  for (const group of data ?? []) {
    const count = Number(group.nombre) || 0;
    total += count;

    if (group.latitude == null || group.longitude == null) continue;

    const names = Array.isArray(group.noms) ? group.noms : [];
    const list = names.map((name) => `<li>${escapeHtml(name)}</li>`).join("");

    const marker = L.marker(
      [Number(group.latitude), Number(group.longitude)],
      { icon: createMarkerIcon(count) }
    );

    marker.bindPopup(`
      <strong>Code postal ${escapeHtml(group.code_postal)}</strong>
      <br>${count} personne${count === 1 ? "" : "s"}
      <hr><ul>${list}</ul>
    `);

    markersLayer.addLayer(marker);
  }

  totalCount.textContent =
    `Nous sommes déjà ${total} constituant${total === 1 ? "" : "s"}`;
}

consent.addEventListener("change", () => {
  submitButton.disabled = !consent.checked;
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!consent.checked) {
    showMessage("Veuillez accepter les conditions.", "error");
    return;
  }

  const payload = {
    nomAffiche: document.getElementById("display-name").value.trim(),
    typeNom: document.getElementById("type-nom").value,
    commune: document.getElementById("commune").value.trim(),
    codePostal: document.getElementById("code-postal").value.trim(),
    email: document.getElementById("email").value.trim()
  };

  submitButton.disabled = true;
  submitButton.textContent = "Enregistrement…";
  showMessage("");

  try {
    const { data, error } = await supabaseClient.functions.invoke(
      FUNCTION_NAME,
      { body: payload }
    );

    if (error) {
  let detail = error.message;

  try {
    const response = error.context;
    if (response) {
      const body = await response.json();
      detail = body.error || detail;
    }
  } catch {
    // On conserve le message d’erreur initial.
  }

  console.error("Erreur de fonction :", error);
  showMessage(detail || "L’enregistrement a échoué.", "error");
  return;
}

    if (data?.error) {
      showMessage(data.error, "error");
      return;
    }

    showMessage("Votre participation a été enregistrée.", "success");
    form.reset();
    submitButton.disabled = true;
    await loadMap();
  } catch (error) {
    console.error(error);
    showMessage("Erreur de connexion. Réessayez.", "error");
  } finally {
    submitButton.textContent = "Valider";
  }
});

loadMap();
