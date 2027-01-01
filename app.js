const CATEGORIES = [
  "Frugt og grønt", "Brød og bageri", "Kød, fisk og pålæg",
  "Mejeri, æg og køl", "Kolonial og konserves", "Krydderier, olie og bagevarer",
  "Kaffe, te og drikkevarer", "Slik og snacks", "Frostvarer",
  "Husholdning og rengøring", "Personlig pleje", "Dyreartikler", "Øvrige varer"
];

const config = window.SUPABASE_CONFIG || {};
const configured = window.supabase?.createClient
  && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(config.url || "")
  && config.anonKey
  && !config.anonKey.includes("YOUR_");
const db = configured ? window.supabase.createClient(config.url, config.anonKey) : null;

let authMode = "login";
let currentUser = null;
let currentList = null;
let accessibleLists = [];
let items = [];
let apiKey = localStorage.getItem("gemini_api_key") || "";
let activeStoreFilter = "Alle";
let realtimeChannel = null;
let toastTimer;
let recognition = null;
let mealPlan = [];

const $ = id => document.getElementById(id);

$("apiKeyInput").value = apiKey;
$("authForm").addEventListener("submit", authenticate);
$("authModeToggle").addEventListener("click", toggleAuthMode);
$("signOutBtn").addEventListener("click", signOut);
$("aiOnboardingCloseBtn").addEventListener("click", closeAiOnboarding);
$("aiOnboardingLaterBtn").addEventListener("click", closeAiOnboarding);
$("aiOnboardingSaveBtn").addEventListener("click", saveAiOnboardingKey);
$("aiOnboardingModal").addEventListener("click", event => {
  if (event.target === $("aiOnboardingModal")) closeAiOnboarding();
});
$("listSelect").addEventListener("change", event => {
  selectList(event.target.value).catch(error => showToast(`Kunne ikke åbne listen: ${error.message}`));
});
$("inviteForm").addEventListener("submit", inviteMember);
$("settingsBtn").addEventListener("click", () => $("settingsBox").classList.toggle("open"));
$("saveKeyBtn").addEventListener("click", saveApiKey);
$("copyBtn").addEventListener("click", copyMarkdown);
$("clearBtn").addEventListener("click", clearAll);
$("mealPlanBtn").addEventListener("click", openMealPlan);
$("offerHunterBtn").addEventListener("click", openOfferHunter);
$("offerHunterCloseBtn").addEventListener("click", closeOfferHunter);
$("offerHunterModal").addEventListener("click", event => {
  if (event.target === $("offerHunterModal")) closeOfferHunter();
});
$("searchOffersBtn").addEventListener("click", searchWeeklyOffers);
$("mealPlanCloseBtn").addEventListener("click", closeMealPlan);
$("mealPlanModal").addEventListener("click", event => {
  if (event.target === $("mealPlanModal")) closeMealPlan();
});
$("generateMealPlanBtn").addEventListener("click", generateMealPlan);
$("addMealIngredientsBtn").addEventListener("click", addMealIngredients);
$("exportMealPlanBtn").addEventListener("click", exportMealPlanToCalendar);
const shareButton = $("shareBtn");
const shareModal = $("shareModal");
const legacyMembersCard = $("membersCard");
if (shareButton) shareButton.addEventListener("click", openShareModal);
if ($("shareCloseBtn")) $("shareCloseBtn").addEventListener("click", closeShareModal);
if (shareModal) shareModal.addEventListener("click", event => {
  if (event.target === shareModal) closeShareModal();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && shareModal && !shareModal.hidden) closeShareModal();
  if (event.key === "Escape" && !$("aiOnboardingModal").hidden) closeAiOnboarding();
  if (event.key === "Escape" && !$("mealPlanModal").hidden) closeMealPlan();
  if (event.key === "Escape" && !$("offerHunterModal").hidden) closeOfferHunter();
});
$("runBtn").addEventListener("click", handleCommand);
$("micBtn").addEventListener("click", toggleVoice);
$("commandInput").addEventListener("keydown", event => {
  if (event.key === "Enter") handleCommand();
});
$("storeFilters").addEventListener("click", event => {
  const chip = event.target.closest("[data-store]");
  if (!chip) return;
  activeStoreFilter = chip.dataset.store;
  render();
});
$("listContainer").addEventListener("change", event => {
  const checkbox = event.target.closest("[data-item-id]");
  if (checkbox) setItemChecked(checkbox.dataset.itemId, checkbox.checked);
});
$("listContainer").addEventListener("click", event => {
  const countButton = event.target.closest("[data-count-id]");
  if (countButton) {
    changeItemCount(countButton.dataset.countId, Number(countButton.dataset.delta));
    return;
  }
  const button = event.target.closest("[data-delete-id]");
  if (button) removeItem(button.dataset.deleteId, false);
});

function showAuthMessage(message, isError = false) {
  $("authMessage").textContent = message;
  $("authMessage").style.color = isError ? "var(--danger)" : "var(--muted)";
}

function toggleAuthMode() {
  authMode = authMode === "login" ? "signup" : "login";
  $("authDescription").textContent = authMode === "login"
    ? "Log ind for at åbne dine delte indkøbslister."
    : "Opret en konto. Din første indkøbsliste bliver automatisk din.";
  $("authPassword").autocomplete = authMode === "login" ? "current-password" : "new-password";
  $("authSubmit").textContent = authMode === "login" ? "Log ind" : "Opret bruger";
  $("authModeToggle").textContent = authMode === "login" ? "Opret en bruger" : "Jeg har allerede en bruger";
  showAuthMessage("");
}

async function authenticate(event) {
  event.preventDefault();
  if (!db) return;
  const button = $("authSubmit");
  button.disabled = true;
  showAuthMessage("");
  try {
    const email = $("authEmail").value.trim().toLowerCase();
    const password = $("authPassword").value;
    if (authMode === "signup") {
      const emailRedirectTo = new URL(".", window.location.href).href;
      const { data, error } = await db.auth.signUp({
        email,
        password,
        options: { emailRedirectTo }
      });
      if (error) throw error;
      if (!data.session) {
        localStorage.setItem("gemini_pending_onboarding_email", email);
        showAuthMessage("Konto oprettet. Tjek din e-mail for at bekræfte adressen, og log derefter ind.");
      } else {
        localStorage.setItem("gemini_pending_onboarding_email", email);
        showAuthMessage("Konto oprettet.");
      }
    } else {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (error) {
    showAuthMessage(error.message || "Kunne ikke logge ind.", true);
  } finally {
    button.disabled = false;
  }
}

async function signOut() {
  const { error } = await db.auth.signOut();
  if (error) showToast(`Kunne ikke logge ud: ${error.message}`);
}

function openAiOnboarding() {
  if (!currentUser) return;
  $("onboardingApiKey").value = apiKey;
  $("aiOnboardingMessage").textContent = "";
  $("aiOnboardingModal").hidden = false;
  document.body.style.overflow = "hidden";
  $("onboardingApiKey").focus();
}

function closeAiOnboarding() {
  if (!$("aiOnboardingModal").hidden) {
    $("aiOnboardingModal").hidden = true;
    document.body.style.overflow = "";
  }
}

async function saveAiOnboardingKey() {
  const key = $("onboardingApiKey").value.trim();
  if (!key) {
    $("aiOnboardingMessage").textContent = "Indsæt en Google Gemini API-nøgle først.";
    return;
  }

  const saveButton = $("aiOnboardingSaveBtn");
  saveButton.disabled = true;
  $("aiOnboardingMessage").textContent = "Kontrollerer API-nøglen...";
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`
    );
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error?.message || "Google kunne ikke godkende API-nøglen.");
    }
  } catch (error) {
    $("aiOnboardingMessage").textContent = `Nøglen kunne ikke godkendes: ${error.message}`;
    return;
  } finally {
    saveButton.disabled = false;
  }

  apiKey = key;
  $("apiKeyInput").value = key;
  localStorage.setItem("gemini_api_key", key);
  if (currentUser) {
    localStorage.removeItem("gemini_pending_onboarding_email");
    localStorage.setItem(`gemini_onboarding_completed_${currentUser.id}`, "true");
  }
  closeAiOnboarding();
  showToast("Google Gemini er konfigureret.");
}

async function handleSession(session) {
  if (!session?.user) {
    if (!$("aiOnboardingModal").hidden) closeAiOnboarding();
    currentUser = null;
    currentList = null;
    accessibleLists = [];
    items = [];
    stopRealtime();
    $("appView").hidden = true;
    $("authView").hidden = false;
    return;
  }
  if (currentUser?.id === session.user.id && !$("appView").hidden) return;

  currentUser = session.user;
  $("authView").hidden = true;
  $("appView").hidden = false;
  $("signedInAs").textContent = currentUser.email || "";
  try {
    await loadLists();
  } catch (error) {
    showToast(`Kunne ikke hente dine indkøbslister: ${error.message}`);
  }
  const pendingEmail = localStorage.getItem("gemini_pending_onboarding_email");
  const onboardingCompleted = localStorage.getItem(`gemini_onboarding_completed_${currentUser.id}`) === "true";
  if (!onboardingCompleted && apiKey) {
    localStorage.removeItem("gemini_pending_onboarding_email");
    localStorage.setItem(`gemini_onboarding_completed_${currentUser.id}`, "true");
  }
  const onboardingStillPending = localStorage.getItem("gemini_pending_onboarding_email");
  if (!onboardingCompleted && pendingEmail === (currentUser.email || "").toLowerCase()) {
    if (onboardingStillPending && !apiKey) openAiOnboarding();
  }
}

async function loadLists() {
  const { data, error } = await db
    .from("list_members")
    .select("list_id, role, shopping_lists!list_members_list_id_fkey(id, name, created_by)")
    .eq("user_id", currentUser.id);
  if (error) throw error;

  const lists = (data || [])
    .map(row => ({ ...row.shopping_lists, role: row.role }))
    .filter(list => list.id);
  if (!lists.length) throw new Error("Din konto er ikke knyttet til en liste. Kontrollér Supabase-opsætningen.");
  accessibleLists = lists;

  const select = $("listSelect");
  select.replaceChildren();
  lists.forEach(list => {
    const option = document.createElement("option");
    option.value = list.id;
    option.textContent = `${list.name}${list.role === "admin" ? " (administrator)" : ""}`;
    select.appendChild(option);
  });

  const storedId = localStorage.getItem(`selected_list_${currentUser.id}`);
  const chosen = lists.find(list => list.id === storedId) || lists[0];
  select.value = chosen.id;
  await selectList(chosen.id);
}

async function selectList(listId) {
  const chosen = accessibleLists.find(list => list.id === listId);
  if (!chosen) return;

  stopRealtime();
  currentList = chosen;
  localStorage.setItem(`selected_list_${currentUser.id}`, chosen.id);
  if (shareButton) shareButton.hidden = chosen.role !== "admin";
  if (legacyMembersCard) legacyMembersCard.hidden = chosen.role !== "admin";
  if (chosen.role !== "admin") closeShareModal();
  activeStoreFilter = "Alle";
  await loadItems();
  if (chosen.role === "admin") await loadMembers();
  realtimeChannel = db.channel(`list-${chosen.id}`)
    .on("postgres_changes", {
      event: "*", schema: "public", table: "grocery_items", filter: `list_id=eq.${chosen.id}`
    }, () => loadItems().catch(error => showToast(`Synkroniseringsfejl: ${error.message}`)))
    .subscribe();
}

function stopRealtime() {
  if (realtimeChannel && db) db.removeChannel(realtimeChannel);
  realtimeChannel = null;
}

async function loadItems() {
  if (!currentList) return;
  const { data, error } = await db
    .from("grocery_items")
    .select("id, name, qty, item_count, is_checked, store, category")
    .eq("list_id", currentList.id)
    .order("created_at", { ascending: true });
  if (error) throw error;
  const loadedItems = data || [];
  items = loadedItems.map(normalizeItemCountFromQty);
  const quantityUpdates = items.filter((item, index) =>
    item.item_count !== loadedItems[index].item_count || item.qty !== loadedItems[index].qty
  );
  for (const item of quantityUpdates) {
    const { error: updateError } = await db.from("grocery_items")
      .update({ item_count: item.item_count, qty: item.qty })
      .eq("list_id", currentList.id)
      .eq("id", item.id);
    if (updateError) throw updateError;
  }
  render();
  await migrateLocalItemsIfNeeded();
}

function normalizeItemCountFromQty(item) {
  if (typeof item.qty !== "string") return item;
  const quantityPattern = /(\d+)\s*(stk\.?|styk(?:ke)?r?)/gi;
  const matches = [...item.qty.matchAll(quantityPattern)];
  if (!matches.length || item.qty.replace(quantityPattern, "").replace(/[,+\s]/g, "")) return item;

  const units = matches.map(match => {
    const unit = match[2].toLowerCase().replace(/\.$/, "");
    return unit.startsWith("styk") ? "stk" : unit;
  });
  if (!units.every(unit => unit === units[0])) return item;

  const count = matches.reduce((total, match) => total + Number(match[1]), 0);
  if (!Number.isSafeInteger(count) || count < 1 || count > 2147483647) return item;

  return {
    ...item,
    item_count: count,
    qty: units[0]
  };
}

async function migrateLocalItemsIfNeeded() {
  if (!currentList || currentList.created_by !== currentUser.id) return;
  const migrationKey = `grocery_migrated_${currentUser.id}`;
  if (localStorage.getItem(migrationKey)) return;
  if (items.length) {
    localStorage.setItem(migrationKey, "true");
    return;
  }

  const previous = JSON.parse(localStorage.getItem("grocery_items") || "[]");
  const migrated = previous
    .filter(item => item && typeof item.name === "string" && item.name.trim())
    .map(item => ({
      id: crypto.randomUUID(),
      list_id: currentList.id,
      name: item.name.trim(),
      qty: typeof item.qty === "string" ? item.qty : "",
      item_count: Number.isInteger(item.item_count) && item.item_count > 0 ? item.item_count : 1,
      is_checked: false,
      store: typeof item.store === "string" ? item.store : "",
      category: CATEGORIES.includes(item.category) ? item.category : "Øvrige varer"
    }))
    .map(normalizeItemCountFromQty);
  if (!migrated.length) {
    localStorage.setItem(migrationKey, "true");
    return;
  }
  const { error } = await db.from("grocery_items").insert(migrated);
  if (error) throw error;
  localStorage.setItem(migrationKey, "true");
  await loadItems();
  showToast("Din tidligere indkøbsliste er flyttet til din konto.");
}

async function openShareModal() {
  if (!currentList || currentList.role !== "admin" || !shareModal) return;
  shareModal.hidden = false;
  document.body.style.overflow = "hidden";
  try {
    await loadMembers();
  } catch (error) {
    showToast(`Kunne ikke hente medlemmer: ${error.message}`);
  }
  $("inviteEmail").focus();
}

function closeShareModal() {
  if (shareModal) shareModal.hidden = true;
  document.body.style.overflow = "";
}

async function loadMembers() {
  if (!currentList || currentList.role !== "admin") return;
  const { data, error } = await db
    .from("list_members")
    .select("user_id, role, profiles!list_members_user_id_fkey(email)")
    .eq("list_id", currentList.id)
    .order("added_at");
  if (error) throw error;
  const container = $("membersList");
  container.replaceChildren();
  (data || []).forEach(member => {
    const row = document.createElement("div");
    row.className = "member-row";
    const email = document.createElement("span");
    email.textContent = member.profiles?.email || "Inviteret bruger";
    const role = document.createElement("span");
    role.className = "muted";
    role.textContent = member.role === "admin" ? "Administrator" : "Medlem";
    row.append(email, role);
    container.appendChild(row);
  });
}

async function inviteMember(event) {
  event.preventDefault();
  if (!currentList || currentList.role !== "admin") return;
  const button = $("inviteButton");
  button.disabled = true;
  try {
    const email = $("inviteEmail").value.trim().toLowerCase();
    const { data, error } = await db.functions.invoke("invite-list-member", {
      body: { list_id: currentList.id, email }
    });
    if (error) {
      let detail = error.message;
      try {
        const body = await error.context.json();
        detail = body.error || detail;
      } catch {}
      throw new Error(detail);
    }
    $("inviteEmail").value = "";
    await loadMembers();
    showToast(data?.message || "Brugeren er tilføjet til indkøbslisten.");
  } catch (error) {
    showToast(`Invitationen mislykkedes: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

function saveApiKey() {
  apiKey = $("apiKeyInput").value.trim();
  localStorage.setItem("gemini_api_key", apiKey);
  if (apiKey && currentUser) {
    localStorage.removeItem("gemini_pending_onboarding_email");
    localStorage.setItem(`gemini_onboarding_completed_${currentUser.id}`, "true");
  }
  $("settingsBox").classList.remove("open");
  showToast("API-nøgle gemt på denne enhed.");
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
}

function openOfferHunter() {
  $("offerHunterModal").hidden = false;
  $("offerHunterMessage").textContent = "";
  document.body.style.overflow = "hidden";
}

function closeOfferHunter() {
  $("offerHunterModal").hidden = true;
  document.body.style.overflow = "";
}

function getCurrentWeekRange() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const format = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return { start: format(start), end: format(end) };
}

function getBrowserPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Din browser understøtter ikke positionsdeling."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      position => resolve({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      }),
      error => reject(new Error(error.code === error.PERMISSION_DENIED
        ? "Giv browseren adgang til din placering for at finde lokale tilbud."
        : "Kunne ikke hente din placering. Kontrollér GPS og prøv igen.")),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 }
    );
  });
}

async function searchWeeklyOffers() {
  const shoppingItems = items.filter(item => !item.is_checked);
  if (!shoppingItems.length) {
    $("offerHunterMessage").textContent = "Indkøbslisten har ingen varer, der mangler at blive købt.";
    return;
  }
  if (shoppingItems.length > 30) {
    $("offerHunterMessage").textContent = "Tilbudsjægeren kan søge efter højst 30 varer ad gangen.";
    return;
  }

  const button = $("searchOffersBtn");
  const resultContainer = $("offerHunterResults");
  button.disabled = true;
  button.textContent = "Søger...";
  $("offerHunterMessage").textContent = "Henter din placering og søger i ugens tilbud...";
  resultContainer.replaceChildren();
  try {
    const position = await getBrowserPosition();
    const week = getCurrentWeekRange();
    const { data, error } = await db.functions.invoke("search-weekly-offers", {
      body: {
        ...position,
        radius: Number($("offerRadius").value),
        week_start: week.start,
        week_end: week.end,
        items: shoppingItems.map(item => ({ id: item.id, name: item.name }))
      }
    });
    if (error) {
      let detail = error.message;
      try {
        const body = await error.context.json();
        detail = body.error || detail;
      } catch {}
      throw new Error(detail);
    }
    if (!Array.isArray(data?.searches)) throw new Error("Tilbudstjenesten returnerede et ugyldigt svar.");
    renderOfferResults(data.searches);
    const failed = data.searches.filter(result => result.error).length;
    const found = data.searches.filter(result => result.offers?.length).length;
    const weekLabel = `${week.start} – ${week.end}`;
    $("offerHunterMessage").textContent = failed
      ? `Ugens tilbud (${weekLabel}). ${found} af ${data.searches.length} varer havde fund. ${failed} søgninger fejlede.`
      : `Ugens tilbud (${weekLabel}). Fund på ${found} af ${data.searches.length} varer.`;
  } catch (error) {
    $("offerHunterMessage").textContent = `Kunne ikke søge efter tilbud: ${error.message}`;
  } finally {
    button.disabled = false;
    button.textContent = "Find tilbud";
  }
}

function bestOfferPerStore(offers) {
  const validOffers = offers.filter(offer => Number.isFinite(Number(offer.price)) && Number(offer.price) >= 0 && offer.store);
  const liters = validOffers.filter(offer => Number.isFinite(offer.price_per_liter));
  const kilograms = validOffers.filter(offer => Number.isFinite(offer.price_per_kg));
  const [unitKey, unitPool] = liters.length >= kilograms.length
    ? ["price_per_liter", liters]
    : ["price_per_kg", kilograms];
  const compareByUnit = unitPool.length * 2 >= validOffers.length && unitPool.length > 0;
  const metric = compareByUnit ? unitKey : "price";
  const comparableOffers = compareByUnit ? unitPool : validOffers;
  const groups = new Map();
  comparableOffers.forEach(offer => {
    const current = groups.get(offer.store);
    if (!current || Number(offer[metric]) < Number(current[metric])) groups.set(offer.store, offer);
  });
  return [...groups.values()].sort((a, b) => Number(a[metric]) - Number(b[metric]));
}

function renderOfferResults(searches) {
  const stores = new Map();
  const notFound = [];
  searches.forEach(result => {
    const productName = result.name || result.item || "Vare";
    if (result.error || !Array.isArray(result.offers) || !result.offers.length) {
      notFound.push({ name: productName, error: result.error || "" });
      return;
    }
    const storeOffers = bestOfferPerStore(result.offers);
    storeOffers.forEach(offer => {
      if (!stores.has(offer.store)) stores.set(offer.store, []);
      stores.get(offer.store).push({ productName, offer });
    });
    if (!storeOffers.length) notFound.push({ name: productName, error: "" });
  });

  const container = $("offerHunterResults");
  container.replaceChildren();
  [...stores.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], "da"))
    .forEach(([store, deals]) => {
      const section = document.createElement("section");
      section.className = "offer-store";
      const heading = document.createElement("h3");
      heading.textContent = store;
      section.appendChild(heading);
      deals.sort((a, b) => a.productName.localeCompare(b.productName, "da"));
      deals.forEach(({ productName, offer }) => {
        const row = document.createElement("div");
        row.className = "offer-row";
        const top = document.createElement("div");
        top.className = "offer-detail";
        const item = document.createElement("span");
        item.className = "offer-item-name";
        item.textContent = productName;
        const price = document.createElement("span");
        price.className = "offer-price";
        price.textContent = `${Number(offer.price).toLocaleString("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr`;
        top.append(item, price);
        row.appendChild(top);
        if (offer.heading) {
          const product = document.createElement("div");
          product.className = "offer-muted";
          product.textContent = offer.heading;
          row.appendChild(product);
        }
        const details = [];
        if (Number.isFinite(offer.price_per_liter)) details.push(`${offer.price_per_liter} kr/l`);
        if (Number.isFinite(offer.price_per_kg)) details.push(`${offer.price_per_kg} kr/kg`);
        if (offer.run_from || offer.run_till) {
          const from = offer.run_from ? new Date(offer.run_from).toLocaleDateString("da-DK") : "";
          const till = offer.run_till ? new Date(offer.run_till).toLocaleDateString("da-DK") : "";
          details.push(`Gælder ${from}${from && till ? "–" : ""}${till}`);
        }
        if (details.length) {
          const meta = document.createElement("div");
          meta.className = "offer-muted";
          meta.textContent = details.join(" · ");
          row.appendChild(meta);
        }
        section.appendChild(row);
      });
      container.appendChild(section);
    });

  if (notFound.length) {
    const section = document.createElement("section");
    section.className = "offer-store";
    const heading = document.createElement("h3");
    heading.textContent = "Ingen tilbud fundet";
    section.appendChild(heading);
    notFound.forEach(result => {
      const row = document.createElement("div");
      row.className = "offer-row offer-muted";
      row.textContent = result.error ? `${result.name}: ${result.error}` : result.name;
      section.appendChild(row);
    });
    container.appendChild(section);
  }
}

function openMealPlan() {
  $("mealPlanModal").hidden = false;
  document.body.style.overflow = "hidden";
  if (!$("mealPlanStartDate").value) {
    const today = new Date();
    const daysUntilMonday = (8 - today.getDay()) % 7 || 7;
    today.setDate(today.getDate() + daysUntilMonday);
    $("mealPlanStartDate").value = formatDateInput(today);
  }
}

function closeMealPlan() {
  $("mealPlanModal").hidden = true;
  document.body.style.overflow = "";
}

async function requestGeminiJson(prompt, { googleSearch = false } = {}) {
  const preferredModels = [];
  let lastError;

  const quotaCooldownUntil = Number(localStorage.getItem("gemini_quota_cooldown_until") || 0);
  if (quotaCooldownUntil > Date.now()) {
    const seconds = Math.ceil((quotaCooldownUntil - Date.now()) / 1000);
    throw new Error(`Google begrænser API-nøglen i øjeblikket. Vent omkring ${seconds} sekunder, og prøv igen.`);
  }

  let cachedModels = [];
  try {
    cachedModels = JSON.parse(localStorage.getItem("gemini_available_models") || "[]");
  } catch {
    cachedModels = [];
  }
  const cacheUntil = Number(localStorage.getItem("gemini_available_models_until") || 0);
  if (cacheUntil > Date.now() && Array.isArray(cachedModels) && cachedModels.length) {
    preferredModels.push(...cachedModels);
  } else {
    try {
      const modelsResponse = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
      );
      const modelsData = await modelsResponse.json();
      if (modelsResponse.ok && Array.isArray(modelsData.models)) {
        const available = modelsData.models
          .filter(model =>
            Array.isArray(model.supportedGenerationMethods)
            && model.supportedGenerationMethods.includes("generateContent")
          )
          .map(model => model.name?.replace(/^models\//, ""))
          .filter(Boolean);
        preferredModels.push(
          ...available.filter(name => name.includes("flash-lite")),
          ...available.filter(name => name.includes("flash") && !name.includes("flash-lite")),
          ...available.filter(name => name.includes("pro"))
        );
        if (preferredModels.length) {
          localStorage.setItem("gemini_available_models", JSON.stringify([...new Set(preferredModels)]));
          localStorage.setItem("gemini_available_models_until", String(Date.now() + 24 * 60 * 60 * 1000));
        }
      }
    } catch (error) {
      lastError = error.message;
    }
  }

  if (!preferredModels.length) {
    preferredModels.push("gemini-2.5-flash-lite", "gemini-2.5-flash");
  }
  preferredModels.push("gemini-2.5-flash-lite", "gemini-2.5-flash");

  const models = [...new Set(preferredModels)].slice(0, 6);
  for (const model of models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const requestBody = {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json" }
    };
    if (googleSearch) requestBody.tools = [{ google_search: {} }];

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody)
    });
    const data = await response.json();

    if (response.status === 429 || data.error?.code === 429) {
      const errorDetails = Array.isArray(data.error?.details) ? data.error.details : [];
      const quotaFailures = errorDetails.flatMap(detail =>
        Array.isArray(detail.violations) ? detail.violations : []
      );
      const quotaSummary = quotaFailures
        .map(violation => {
          const dimensions = Object.entries(violation.quotaDimensions || {})
            .map(([key, value]) => `${key}=${value}`)
            .join(", ");
          const quota = [
            violation.quotaMetric || violation.quotaId,
            violation.quotaValue ? `grænse=${violation.quotaValue}` : "",
          ].filter(Boolean).join(", ");
          return [quota, dimensions].filter(Boolean).join("; ");
        })
        .filter(Boolean)
        .join("; ");
      const retryDetail = errorDetails.find(detail =>
        typeof detail["retryDelay"] === "string"
      );
      const retrySeconds = Number.parseInt(retryDetail?.retryDelay || "", 10);
      const cooldownSeconds = Number.isFinite(retrySeconds) && retrySeconds > 0
        ? retrySeconds
        : 60;
      localStorage.setItem("gemini_quota_cooldown_until", String(Date.now() + cooldownSeconds * 1000));
      const diagnostic = [
        `Google afviste ${model} (${data.error?.status || response.status}).`,
        data.error?.message,
        quotaSummary ? `Kvote: ${quotaSummary}.` : "",
        `Vent omkring ${cooldownSeconds} sekunder.`
      ].filter(Boolean).join(" ");
      throw new Error(`${diagnostic} Se https://aistudio.google.com/rate-limit.`);
    }
    if (response.status === 404) {
      lastError ||= data.error?.message || `Modellen ${model} er ikke tilgængelig.`;
      continue;
    }
    if (response.status === 400) {
      lastError ||= data.error?.message || `Modellen ${model} kunne ikke behandle forespørgslen.`;
      continue;
    }
    if (!response.ok || data.error) {
      throw new Error(data.error?.message || `Serveren svarede med status ${response.status}.`);
    }

    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("AI'en returnerede ikke et svar.");
    return JSON.parse(text);
  }

  throw new Error(lastError || "Ingen tilgængelig Gemini-model kunne behandles.");
}

async function generateMealPlan() {
  if (!apiKey) {
    $("mealPlanMessage").textContent = "Indsæt først din Gemini API-nøgle under ⚙️.";
    return;
  }

  const button = $("generateMealPlanBtn");
  const addButton = $("addMealIngredientsBtn");
  button.disabled = true;
  button.textContent = "Genererer...";
  $("mealPlanMessage").textContent = "";
  addButton.disabled = true;

  const preferences = $("mealPlanPreferences").value.trim();
  const prompt = `Lav en varieret dansk aftensmadsmadplan for mandag til søndag ud fra din generelle madlavningsviden. Du har ikke adgang til websøgning.
Brugerens ønsker og hensyn: ${JSON.stringify(preferences || "Ingen særlige ønsker")}
Returner KUN gyldig JSON i dette format:
{"days":[{"day":"Mandag","meal":"Rettens navn","description":"Kort beskrivelse af retten","preparationSummary":"Kort fremgangsmåde på 2-3 sætninger","ingredients":[{"name":"Ingrediens","qty":"Mængde","category":"En af disse kategorier"}]}]}
Lav præcis syv forskellige hverdagsretter og ingredienser til 2-4 personer. Skriv kun en kort fremgangsmåde, ikke en lang opskrift. Returner ikke links eller URL'er.
Gyldige kategorier: ${JSON.stringify(CATEGORIES)}`;

  try {
    const reply = await requestGeminiJson(prompt);
    if (!Array.isArray(reply.days) || reply.days.length !== 7) {
      throw new Error("AI'en returnerede ikke en madplan med syv dage.");
    }
    mealPlan = reply.days.map((day, index) => {
      if (!day || typeof day.meal !== "string" || !day.meal.trim() || !Array.isArray(day.ingredients)) {
        throw new Error(`Madplanen mangler en ret eller ingredienser for dag ${index + 1}.`);
      }
      return {
        day: typeof day.day === "string" && day.day.trim() ? day.day.trim() : `Dag ${index + 1}`,
        meal: day.meal.trim(),
        recipeUrl: "",
        description: typeof day.description === "string" ? day.description.trim() : "",
        preparationSummary: typeof day.preparationSummary === "string" ? day.preparationSummary.trim() : "",
        ingredients: day.ingredients
          .filter(ingredient => ingredient && typeof ingredient.name === "string" && ingredient.name.trim())
          .map(ingredient => ({
            name: ingredient.name.trim(),
            qty: typeof ingredient.qty === "string" ? ingredient.qty.trim() : "",
            category: CATEGORIES.includes(ingredient.category) ? ingredient.category : "Øvrige varer"
          }))
      };
    });
    renderMealPlan();
    addButton.disabled = !mealPlan.some(day => day.ingredients.length);
    $("exportMealPlanBtn").disabled = false;
    $("mealPlanMessage").textContent = "Madplanen er klar. Tilføj alle ingredienser til din indkøbsliste, når du er klar.";
  } catch (error) {
    mealPlan = [];
    $("mealPlanResults").replaceChildren();
    $("exportMealPlanBtn").disabled = true;
    $("mealPlanMessage").textContent = `Kunne ikke generere madplanen: ${error.message}`;
  } finally {
    button.disabled = false;
    button.textContent = "Generér 7 dage";
  }
}

function renderMealPlan() {
  const results = $("mealPlanResults");
  results.replaceChildren();
  mealPlan.forEach(day => {
    const section = document.createElement("section");
    section.className = "meal-day";
    const heading = document.createElement("h3");
    heading.textContent = `${day.day}: ${day.meal}`;
    section.appendChild(heading);
    if (day.description) {
      const description = document.createElement("p");
      description.className = "muted";
      description.textContent = day.description;
      section.appendChild(description);
    }
    if (day.preparationSummary) {
      const preparation = document.createElement("p");
      preparation.textContent = day.preparationSummary;
      section.appendChild(preparation);
    }
    const ingredients = document.createElement("ul");
    day.ingredients.forEach(ingredient => {
      const item = document.createElement("li");
      item.textContent = `${ingredient.name}${ingredient.qty ? ` – ${ingredient.qty}` : ""}`;
      ingredients.appendChild(item);
    });
    section.appendChild(ingredients);
    results.appendChild(section);
  });
}

function formatDateInput(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function escapeIcsText(value) {
  return String(value)
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function foldIcsLine(line) {
  const encoder = new TextEncoder();
  const parts = [];
  let current = "";
  let bytes = 0;
  for (const character of line) {
    const length = encoder.encode(character).length;
    if (bytes + length > 73) {
      parts.push(current);
      current = ` ${character}`;
      bytes = 1 + length;
    } else {
      current += character;
      bytes += length;
    }
  }
  parts.push(current);
  return parts.join("\r\n");
}

function exportMealPlanToCalendar() {
  if (!mealPlan.length) return;
  const startDateValue = $("mealPlanStartDate").value;
  const timeValue = $("mealPlanTime").value;
  if (!startDateValue || !timeValue) {
    $("mealPlanMessage").textContent = "Vælg startdato og spisetid, før du tilføjer madplanen til kalenderen.";
    return;
  }

  const [year, month, day] = startDateValue.split("-").map(Number);
  const [hours, minutes] = timeValue.split(":").map(Number);
  const date = new Date(year, month - 1, day, 12);
  const now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//AI Indkoeb//Uge-madplan//DA",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH"
  ];

  mealPlan.forEach((meal, index) => {
    const eventDate = new Date(date);
    eventDate.setDate(date.getDate() + index);
    const datePart = `${eventDate.getFullYear()}${String(eventDate.getMonth() + 1).padStart(2, "0")}${String(eventDate.getDate()).padStart(2, "0")}`;
    const start = `${datePart}T${String(hours).padStart(2, "0")}${String(minutes).padStart(2, "0")}00`;
    const endDate = new Date(eventDate);
    endDate.setHours(hours, minutes + 60, 0, 0);
    const end = `${endDate.getFullYear()}${String(endDate.getMonth() + 1).padStart(2, "0")}${String(endDate.getDate()).padStart(2, "0")}T${String(endDate.getHours()).padStart(2, "0")}${String(endDate.getMinutes()).padStart(2, "0")}00`;
    const description = [
      meal.description,
      meal.preparationSummary ? `Kort fremgangsmåde: ${meal.preparationSummary}` : "",
      `Ingredienser: ${meal.ingredients.map(item => `${item.name}${item.qty ? ` (${item.qty})` : ""}`).join(", ")}`,
      meal.recipeUrl ? `Opskrift: ${meal.recipeUrl}` : ""
    ].filter(Boolean).join("\n\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${crypto.randomUUID()}@ai-indkoeb`,
      `DTSTAMP:${now}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${escapeIcsText(`Aftensmad: ${meal.meal}`)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      ...(meal.recipeUrl ? [`URL:${escapeIcsText(meal.recipeUrl)}`] : []),
      "END:VEVENT"
    );
  });
  lines.push("END:VCALENDAR");

  const calendar = lines.map(foldIcsLine).join("\r\n");
  const blob = new Blob([calendar], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "uge-madplan.ics";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  $("mealPlanMessage").textContent = "Kalenderfilen er hentet. Åbn uge-madplan.ics for at føje de syv aftensmåltider til kalenderen.";
}

async function addMealIngredients() {
  if (!mealPlan.length || !currentList) return;
  const previousItems = items.map(item => ({ ...item }));
  const nextItems = [...previousItems];
  let added = 0;

  mealPlan.flatMap(day => day.ingredients).forEach(ingredient => {
    const existing = nextItems.find(item => item.name.trim().toLocaleLowerCase("da") === ingredient.name.toLocaleLowerCase("da"));
    if (existing) {
      if (ingredient.qty && !existing.qty.includes(ingredient.qty)) {
        existing.qty = existing.qty ? `${existing.qty}, ${ingredient.qty}` : ingredient.qty;
      }
      return;
    }
    nextItems.push({
      id: crypto.randomUUID(),
      name: ingredient.name,
      qty: ingredient.qty,
      item_count: 1,
      is_checked: false,
      store: "",
      category: ingredient.category
    });
    added++;
  });

  const button = $("addMealIngredientsBtn");
  button.disabled = true;
  try {
    await persistItems(nextItems, previousItems);
    showToast(added ? `${added} ingredienser tilføjet til indkøbslisten.` : "Ingredienserne findes allerede på indkøbslisten.");
  } catch (error) {
    showToast(`Kunne ikke tilføje ingredienser: ${error.message}`);
    button.disabled = false;
  }
}

async function persistItems(nextItems, previousItems = items) {
  if (!currentList) throw new Error("Vælg en indkøbsliste først.");
  const normalized = nextItems.map(item => ({
    id: item.id,
    list_id: currentList.id,
    name: item.name,
    qty: item.qty || "",
    item_count: Number.isInteger(item.item_count) && item.item_count > 0 ? item.item_count : 1,
    is_checked: Boolean(item.is_checked),
    store: item.store || "",
    category: CATEGORIES.includes(item.category) ? item.category : "Øvrige varer"
  }));
  if (normalized.length) {
    const { error } = await db.from("grocery_items").upsert(normalized, { onConflict: "id" });
    if (error) throw error;
  }
  const keepIds = new Set(normalized.map(item => item.id));
  const removedIds = previousItems.filter(item => !keepIds.has(item.id)).map(item => item.id);
  if (removedIds.length) {
    const { error } = await db.from("grocery_items")
      .delete()
      .eq("list_id", currentList.id)
      .in("id", removedIds);
    if (error) throw error;
  }
  await loadItems();
}

async function handleCommand() {
  const input = $("commandInput");
  const raw = input.value.trim();
  if (!raw) return;
  if (!apiKey) {
    alert("Tryk på tandhjulet øverst og indsæt din Gemini API-nøgle først.");
    $("settingsBox").classList.add("open");
    return;
  }

  const button = $("runBtn");
  button.disabled = true;
  button.textContent = "⏳";
  try {
    const itemsAtRequest = items.map(item => ({ ...item }));
    const prompt = `Du er en dansk indkøbsassistent. Opdater indkøbslisten ud fra brugerens besked.
Kategorier (brug KUN disse eksakte navne): ${JSON.stringify(CATEGORIES)}
Nuværende liste: ${JSON.stringify(itemsAtRequest)}
Brugerens besked: ${JSON.stringify(raw)}
Undgå dubletter. Bevar eksisterende varers is_checked-status uændret, medmindre brugeren specifikt beder om at ændre den. Fjern kun varer, brugeren eksplicit vil fjerne. item_count er antal hele enheder, som brugeren beder om (f.eks. 3 gulerødder => item_count: 3). Skriv ikke styktal i qty; brug kun qty til vægt eller volumen, f.eks. "800 g". Returner KUN JSON:
{"items":[{"id":"eksisterende-id-eller-nyt","name":"Varenavn","qty":"","item_count":1,"is_checked":false,"store":"","category":"Kategori"}],"message":"Kort svar på dansk"}`;
    const reply = await requestGeminiJson(prompt);
    if (!Array.isArray(reply.items)) throw new Error("AI-svaret indeholder ikke en gyldig indkøbsliste.");
    const existingById = new Map(itemsAtRequest.map(item => [item.id, item]));
    const nextItems = reply.items
      .filter(item => item && typeof item.name === "string" && item.name.trim())
      .map(item => {
        const existing = existingById.get(item.id);
        return {
          id: existing ? existing.id : crypto.randomUUID(),
          name: item.name.trim(),
          qty: typeof item.qty === "string" ? item.qty : "",
          item_count: Number.isInteger(item.item_count) && item.item_count > 0
            ? item.item_count
            : existing?.item_count || 1,
          is_checked: existing ? Boolean(existing.is_checked) : Boolean(item.is_checked),
          store: typeof item.store === "string" ? item.store : "",
          category: CATEGORIES.includes(item.category) ? item.category : "Øvrige varer"
        };
      })
      .map(normalizeItemCountFromQty);
    await persistItems(nextItems, itemsAtRequest);
    input.value = "";
    showToast(typeof reply.message === "string" ? reply.message : "Listen er opdateret!");
  } catch (error) {
    showToast(`Fejl: ${error.message}`);
  } finally {
    button.disabled = false;
    button.textContent = "Tilføj";
  }
}

async function removeItem(id) {
  const item = items.find(entry => entry.id === id);
  if (!item || !currentList) return;
  const { data, error } = await db.from("grocery_items")
    .delete()
    .eq("list_id", currentList.id)
    .eq("id", id)
    .select("id");
  if (error) {
    showToast(`Kunne ikke opdatere listen: ${error.message}`);
    return;
  }
  if (!data?.some(deleted => deleted.id === id)) {
    showToast("Varen blev ikke slettet. Kontrollér adgang til indkøbslisten, og prøv igen.");
    return;
  }
  items = items.filter(entry => entry.id !== id);
  render();
}

async function setItemChecked(id, isChecked) {
  if (!currentList) return;
  const item = items.find(entry => entry.id === id);
  if (!item || item.is_checked === isChecked) return;
  const { error } = await db.from("grocery_items")
    .update({ is_checked: isChecked })
    .eq("list_id", currentList.id)
    .eq("id", id);
  if (error) {
    showToast(`Kunne ikke opdatere varen: ${error.message}`);
    render();
    return;
  }
  item.is_checked = isChecked;
  render();
  if (isChecked) showToast(`✓ Købt: ${item.name}`);
}

async function changeItemCount(id, delta) {
  if (!currentList || !Number.isInteger(delta) || ![-1, 1].includes(delta)) return;
  const item = items.find(entry => entry.id === id);
  if (!item) return;
  const currentCount = Number.isInteger(item.item_count) && item.item_count > 0 ? item.item_count : 1;
  const nextCount = Math.max(1, currentCount + delta);
  if (nextCount === currentCount) return;

  const { error } = await db.from("grocery_items")
    .update({ item_count: nextCount })
    .eq("list_id", currentList.id)
    .eq("id", id);
  if (error) {
    showToast(`Kunne ikke ændre antal: ${error.message}`);
    return;
  }
  item.item_count = nextCount;
  render();
}

async function clearAll() {
  if (!currentList || !confirm("Tøm hele indkøbslisten?")) return;
  const { data, error } = await db.from("grocery_items")
    .delete()
    .eq("list_id", currentList.id)
    .select("id");
  if (error) {
    showToast(`Kunne ikke tømme listen: ${error.message}`);
    return;
  }
  const deletedIds = new Set((data || []).map(item => item.id));
  if (items.some(item => !deletedIds.has(item.id))) {
    showToast("Listen blev ikke tømt helt. Kontrollér adgang til indkøbslisten, og prøv igen.");
    await loadItems();
    return;
  }
  items = items.filter(item => !deletedIds.has(item.id));
  render();
  showToast("Indkøbslisten er tømt.");
}

async function copyMarkdown() {
  let markdown = "# Indkøbsliste\n\n";
  CATEGORIES.forEach(category => {
    const categoryItems = items.filter(item => item.category === category);
    if (categoryItems.length) {
      markdown += `## ${category}\n` + categoryItems.map(item => {
        const meta = [item.qty, item.store].filter(Boolean).join(" - ");
        const count = Number.isInteger(item.item_count) && item.item_count > 1 ? ` ×${item.item_count}` : "";
        return `- [${item.is_checked ? "x" : " "}] ${item.name}${count}${meta ? ` (${meta})` : ""}`;
      }).join("\n") + "\n\n";
    }
  });
  try {
    await navigator.clipboard.writeText(markdown.trim());
    showToast("Kopieret som Markdown!");
  } catch {
    showToast("Kunne ikke kopiere. Kontrollér browserens tilladelser.");
  }
}

function render() {
  const stores = [...new Set(items.map(item => item.store).filter(Boolean))];
  if (activeStoreFilter !== "Alle" && !stores.includes(activeStoreFilter)) activeStoreFilter = "Alle";
  const filters = $("storeFilters");
  filters.replaceChildren();
  if (stores.length) {
    ["Alle", ...stores].forEach(store => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `chip${activeStoreFilter === store ? " active" : ""}`;
      chip.dataset.store = store;
      chip.textContent = store;
      filters.appendChild(chip);
    });
  }

  const container = $("listContainer");
  container.replaceChildren();
  const filtered = activeStoreFilter === "Alle" ? items : items.filter(item => item.store === activeStoreFilter);
  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "card muted";
    empty.style.textAlign = "center";
    empty.style.padding = "28px";
    empty.textContent = "Indkøbslisten er tom 🎉";
    container.appendChild(empty);
    return;
  }

  CATEGORIES.forEach(category => {
    const categoryItems = filtered.filter(item => !item.is_checked && item.category === category);
    if (!categoryItems.length) return;
    const card = document.createElement("section");
    card.className = "card";
    const title = document.createElement("h2");
    title.className = "category-title";
    title.textContent = category;
    card.appendChild(title);
    categoryItems.forEach(item => card.appendChild(renderItemRow(item)));
    container.appendChild(card);
  });

  const checkedItems = filtered.filter(item => item.is_checked);
  if (checkedItems.length) {
    const card = document.createElement("section");
    card.className = "card checked-items";
    const title = document.createElement("h2");
    title.className = "category-title";
    title.textContent = "Købt";
    card.appendChild(title);
    checkedItems.forEach(item => card.appendChild(renderItemRow(item)));
    container.appendChild(card);
  }
}

function renderItemRow(item) {
  const row = document.createElement("div");
  row.className = `item${item.is_checked ? " checked" : ""}`;
  const left = document.createElement("div");
  left.className = "item-left";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.id = `item-${item.id}`;
  checkbox.checked = Boolean(item.is_checked);
  checkbox.dataset.itemId = item.id;
  checkbox.setAttribute("aria-label", item.is_checked
    ? `Markér ${item.name} som ikke købt`
    : `Markér ${item.name} som købt`);
  const name = document.createElement("label");
  name.className = "item-name";
  name.htmlFor = checkbox.id;
  name.textContent = item.name;
  left.append(checkbox, name);
  const count = Number.isInteger(item.item_count) && item.item_count > 0 ? item.item_count : 1;
  const countControls = document.createElement("span");
  countControls.className = "item-count";
  const decrease = document.createElement("button");
  decrease.type = "button";
  decrease.dataset.countId = item.id;
  decrease.dataset.delta = "-1";
  decrease.setAttribute("aria-label", `Reducer antal ${item.name}`);
  decrease.textContent = "−";
  decrease.disabled = count <= 1;
  const countValue = document.createElement("span");
  countValue.className = "item-count-value";
  countValue.textContent = String(count);
  countValue.setAttribute("aria-label", `Antal: ${count}`);
  const increase = document.createElement("button");
  increase.type = "button";
  increase.dataset.countId = item.id;
  increase.dataset.delta = "1";
  increase.setAttribute("aria-label", `Øg antal ${item.name}`);
  increase.textContent = "+";
  countControls.append(decrease, countValue, increase);
  left.appendChild(countControls);
  if (item.qty) {
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = item.qty;
    left.appendChild(badge);
  }
  if (item.store) {
    const badge = document.createElement("span");
    badge.className = "badge store";
    badge.textContent = item.store;
    left.appendChild(badge);
  }
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "delete-btn";
  remove.dataset.deleteId = item.id;
  remove.setAttribute("aria-label", `Slet ${item.name}`);
  remove.textContent = "✕";
  row.append(left, remove);
  return row;
}

function toggleVoice() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    showToast("Stemmeinput understøttes ikke i denne browser.");
    return;
  }
  if (recognition) {
    recognition.stop();
    return;
  }
  recognition = new SpeechRecognition();
  recognition.lang = "da-DK";
  recognition.interimResults = false;
  recognition.onstart = () => $("micBtn").classList.add("listening");
  recognition.onresult = event => {
    $("commandInput").value = event.results[0][0].transcript;
  };
  recognition.onerror = () => showToast("Stemmeinput kunne ikke startes.");
  recognition.onend = () => {
    recognition = null;
    $("micBtn").classList.remove("listening");
  };
  recognition.start();
}

function initialize() {
  if (!db) {
    $("configNotice").hidden = false;
    $("configNotice").textContent = "Siden mangler Supabase-konfiguration. Følg opsætningsvejledningen i repositoryets README.";
    $("authForm").hidden = true;
    $("authModeToggle").hidden = true;
    return;
  }
  db.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => handleSession(session), 0);
  });
  db.auth.getSession()
    .then(({ data, error }) => {
      if (error) throw error;
      return handleSession(data.session);
    })
    .catch(error => showAuthMessage(`Kunne ikke starte login: ${error.message}`, true));
}

initialize();
