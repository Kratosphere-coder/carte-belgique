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

let communesParCodePostal = null;

function showMessage(text, type = "") {
  message.textContent = text;
  message.className = `message ${type}`;
}

function escapeHtml(value) {
  const element = document.createElement("div");
  element.textContent = String(value ?? "");
  return element.innerHTML;
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[-'’]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function loadPostalCodes() {
  if (communesParCodePostal) {
    return communesParCodePostal;
  }

  const response = await fetch("./codes_postaux.json");
  if (!response.ok) {
    throw new Error(`Impossible de charger codes_postaux.json (HTTP ${response.status})`);
  }

  const list = await response.json();
  const byZip = {};

  for (const item of list) {
    const zip = String(item.zip ?? "").trim();
    const lat = Number(item.lat);
    const lng = Number(item.lng);

    if (!zip || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    if (!byZip[zip]) {
      byZip[zip] = [];
    }

    byZip[zip].push({
      city: String(item.city ?? "").trim(),
      normCity: normalizeText(item.city),
      lat,
      lng
    });
  }

  communesParCodePostal = byZip;
  return communesParCodePostal;
}

function findCoordinates(byZip, codePostal, commune) {
  const candidates = byZip[codePostal];
  if (!candidates || candidates.length === 0) {
    return null;
  }

  const target = normalizeText(commune);

  // 1. Correspondance exacte sur le nom de la commune
  const exact = candidates.find((item) => item.normCity === target);
  if (exact) return exact;

  // 2. Correspondance partielle si légère différence d’écriture
  const partial = candidates.find(
    (item) =>
      item.normCity &&
      target &&
      (item.normCity.includes(target) || target.includes(item.normCity))
  );
  if (partial) return partial;

  // 3. Repli sur la première commune du code postal
  return candidates[0];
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
    `citoyen ou collectif inscrit sur la carte ${total} constituant${total === 1 ? "" : "s"}`;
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

  const commune = document.getElementById("commune").value.trim();
  const codePostal = document.getElementById("code-postal").value.trim();

  submitButton.disabled = true;
  submitButton.textContent = "Enregistrement…";
  showMessage("");

  try {
    const byZip = await loadPostalCodes();
    const coords = findCoordinates(byZip, codePostal, commune);

    if (!coords) {
      showMessage(
        "Code postal belge introuvable. Vérifiez les 4 chiffres.",
        "error"
      );
      submitButton.disabled = false;
      return;
    }

    const payload = {
      nomAffiche: document.getElementById("display-name").value.trim(),
      typeNom: document.getElementById("type-nom").value,
      commune,
      codePostal,
      email: document.getElementById("email").value.trim(),
      latitude: coords.lat,
      longitude: coords.lng
    };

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
      submitButton.disabled = false;
      return;
    }

    if (data?.error) {
      showMessage(data.error, "error");
      submitButton.disabled = false;
      return;
    }

    showMessage("Merci pour votre inscription ! Votre demande a bien été enregistrée. Nous allons vérifier les informations avant de publier votre inscription sur notre carte citoyenne.", "success");
    form.reset();
    submitButton.disabled = true;
    await loadMap();
  } catch (error) {
    console.error("Erreur :", error);
    showMessage("Erreur de connexion. Réessayez.", "error");
    submitButton.disabled = false;
  } finally {
    submitButton.textContent = "Valider";
  }
});

loadPostalCodes().catch((error) => {
  console.error("Erreur préchargement codes_postaux.json :", error);
});
loadMap();
