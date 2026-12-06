const client = window.ajSupabase;
const searchInput = document.querySelector("#product-search");
const searchForm = document.querySelector(".search-form");
const productGrid = document.querySelector("#product-grid");
const filterRow = document.querySelector(".filter-row");
const categoryGrid = document.querySelector("#category-grid");
const noResults = document.querySelector("#no-results");
const menuToggle = document.querySelector(".menu-toggle");
const navigation = document.querySelector("#primary-navigation");
const cartButton = document.querySelector(".cart-button");
const cartPanel = document.querySelector("#cart-panel");
const cartBackdrop = document.querySelector("#cart-backdrop");
const cartClose = document.querySelector(".cart-close");
const cartItemsContainer = document.querySelector("#cart-items");
const cartEmpty = document.querySelector("#cart-empty");
const cartSummary = document.querySelector("#cart-summary");
const cartCount = document.querySelector(".cart-count");
const cartEmptySignin = document.querySelector("#cart-empty-signin");
const accountButton = document.querySelector("#account-button");
const authDialog = document.querySelector("#auth-dialog");
const authForm = document.querySelector("#auth-form");
const authStatus = document.querySelector("#auth-status");
const googleSignInButton = document.querySelector("#google-signin");
const toast = document.querySelector("#toast");
const newsletterForm = document.querySelector("#newsletter-form");
const newsletterMessage = document.querySelector("#newsletter-message");
const ordersButton = document.querySelector("#orders-button");
const ordersDialog = document.querySelector("#orders-dialog");
const ordersStatus = document.querySelector("#orders-status");
const myOrdersList = document.querySelector("#my-orders-list");
const paymentProofInput = document.querySelector("#payment-proof");
const onlinePaymentInput = document.querySelector('input[name="payment_method"][value="manual_online"]');
const AUTH_REQUEST_TIMEOUT_MS = 20000;
const PAYMENT_PROOF_MAX_BYTES = 8 * 1024 * 1024;

let activeCategory = "All";
let toastTimeout;
let currentSession = null;
let currentSessionToken = null;
let pendingProductId = null;
let authMode = "signin";
let products = [];
let categories = [];
const cart = new Map();

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toast.classList.remove("is-visible"), 3600);
}

function reportStoreError(message, error) {
  const details = error && error.message ? ` ${error.message}` : "";
  showToast(`${message}${details}`);
}

function formValue(selector) {
  return document.querySelector(selector).value.trim();
}

function formatPrice(amount) {
  return `PKR ${Number(amount).toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;
}

function renderPaymentDetails(content) {
  const accountName = content.payment_account_name || "";
  const accountNumber = content.payment_account_number || "";
  const bankName = content.payment_bank_name || "";
  const qrPath = content.payment_qr_path || "";
  const qrUrl = qrPath && client
    ? client.storage.from("payment-qr").getPublicUrl(qrPath).data.publicUrl
    : content.payment_qr_url || "";
  const isConfigured = Boolean(accountName.trim() && accountNumber.trim());

  document.querySelector("#payment-account-name").textContent = accountName || "Not configured";
  document.querySelector("#payment-bank-name").textContent = bankName || "Not configured";
  document.querySelector("#payment-account-number").textContent = accountNumber || "Not configured";
  document.querySelector("#payment-instructions").textContent = content.payment_instructions || "";
  document.querySelector("#payment-instructions").hidden = !content.payment_instructions;

  const qrImage = document.querySelector("#payment-qr-image");
  const qrStatus = document.querySelector("#payment-qr-status");
  qrImage.hidden = true;
  qrStatus.hidden = true;
  qrImage.removeAttribute("src");
  qrImage.onload = () => {
    if (qrImage.naturalWidth > 0) {
      qrImage.hidden = false;
      qrStatus.hidden = true;
    } else {
      qrImage.onerror();
    }
  };
  qrImage.onerror = () => {
    qrImage.hidden = true;
    qrStatus.textContent = "The QR image could not be loaded. Please use the account details above or contact the store.";
    qrStatus.hidden = false;
  };
  if (qrUrl) {
    qrImage.src = qrUrl;
    if (qrImage.complete) {
      if (qrImage.naturalWidth > 0) qrImage.onload();
      else qrImage.onerror();
    }
  }

  onlinePaymentInput.disabled = !isConfigured;
  document.querySelector("#payment-setup-message").hidden = isConfigured;
}

function updateCheckoutPaymentUI() {
  const method = document.querySelector('input[name="payment_method"]:checked')?.value || "";
  const isOnline = method === "manual_online";
  document.querySelector("#online-payment-panel").hidden = !isOnline;
  paymentProofInput.required = isOnline;
  document.querySelector("#checkout-submit").textContent = isOnline
    ? "Place online order"
    : method === "cash_on_delivery" ? "Place COD order" : "Place order";
}

function prepareImage(image) {
  image.addEventListener("error", () => {
    image.hidden = true;
  }, { once: true });
}

function filterProducts() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  let visibleCount = 0;

  productGrid.querySelectorAll(".product-card").forEach((card) => {
    const categoryMatches = activeCategory === "All" || card.dataset.category === activeCategory;
    const searchMatches = `${card.dataset.name} ${card.dataset.categoryName || card.dataset.category}`.toLocaleLowerCase().includes(query);
    const visible = categoryMatches && searchMatches;
    card.hidden = !visible;
    if (visible) visibleCount += 1;
  });
  noResults.hidden = visibleCount > 0;
}

function selectCategory(category) {
  activeCategory = category;
  filterRow.querySelectorAll(".filter-chip").forEach((button) => {
    const selected = button.dataset.filter === category;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  filterProducts();
}

function renderFilters() {
  const selected = activeCategory;
  const buttons = [["All", "All"], ...categories.filter((category) => category.is_active).map((category) => [category.slug, category.name])];
  filterRow.replaceChildren();
  buttons.forEach(([value, label]) => {
    const button = document.createElement("button");
    button.className = "filter-chip";
    button.type = "button";
    button.dataset.filter = value;
    button.textContent = value === "All" ? "All" : label;
    button.setAttribute("aria-pressed", String(value === selected));
    if (value === selected) button.classList.add("is-selected");
    button.addEventListener("click", () => selectCategory(value));
    filterRow.append(button);
  });
  if (!buttons.some(([value]) => value === selected)) activeCategory = "All";
  selectCategory(activeCategory);
}

function renderCategories() {
  categoryGrid.replaceChildren();
  categories.filter((category) => category.is_active).forEach((category, index) => {
    const link = document.createElement("a");
    link.className = `category-card${index === 0 ? " category-large" : ""}`;
    link.href = "#featured";
    link.dataset.categoryLink = category.slug;

    const image = document.createElement("img");
    image.alt = "";
    image.loading = "lazy";
    if (category.image_url) image.src = category.image_url;
    else image.hidden = true;
    prepareImage(image);

    const number = document.createElement("span");
    number.className = "category-number";
    number.textContent = String(index + 1).padStart(2, "0");

    const info = document.createElement("span");
    info.className = "category-info";
    const name = document.createElement("span");
    name.textContent = category.name;
    const arrow = document.createElement("span");
    arrow.className = "category-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "↗";
    info.append(name, arrow);
    link.append(image, number, info);
    categoryGrid.append(link);
  });
}

function renderProducts() {
  const categoryBySlug = new Map(categories.map((category) => [category.slug, category]));
  productGrid.replaceChildren();
  products.filter((product) => product.is_active).forEach((product) => {
    const category = categoryBySlug.get(product.category_slug);
    const card = document.createElement("article");
    card.className = "product-card";
    card.dataset.productId = product.id;
    card.dataset.category = product.category_slug || "";
    card.dataset.categoryName = category?.name || "Accessories";
    card.dataset.name = product.name;

    const imageWrap = document.createElement("div");
    imageWrap.className = "product-image";
    const badge = document.createElement("span");
    badge.className = "product-badge badge-soft";
    badge.textContent = product.price_pkr === null ? "PRICE COMING SOON" : product.stock < 1 ? "OUT OF STOCK" : "AJ ACCESSORIES";
    const image = document.createElement("img");
    image.alt = product.name;
    image.loading = "lazy";
    if (product.image_url) image.src = product.image_url;
    else image.hidden = true;
    prepareImage(image);
    const addButton = document.createElement("button");
    addButton.className = "quick-add";
    addButton.type = "button";
    addButton.dataset.addProduct = product.id;
    addButton.disabled = product.price_pkr === null || Number(product.price_pkr) <= 0 || product.stock < 1;
    addButton.append(document.createTextNode(addButton.disabled ? "Unavailable" : "Add to bag "));
    const plus = document.createElement("span");
    plus.setAttribute("aria-hidden", "true");
    plus.textContent = "+";
    addButton.append(plus);
    imageWrap.append(badge, image, addButton);

    const details = document.createElement("div");
    details.className = "product-details";
    const info = document.createElement("div");
    const categoryLabel = document.createElement("p");
    categoryLabel.className = "product-category";
    categoryLabel.textContent = category?.name?.toLocaleUpperCase() || "ACCESSORIES";
    const title = document.createElement("h3");
    title.textContent = product.name;
    info.append(categoryLabel, title);
    const price = document.createElement("p");
    price.className = "product-price";
    price.textContent = product.price_pkr === null ? "Price coming soon" : formatPrice(product.price_pkr);
    details.append(info, price);
    card.append(imageWrap, details);
    productGrid.append(card);
  });
  filterProducts();
}

function applyStoreContent(content, promotion) {
  if (Object.prototype.hasOwnProperty.call(content, "announcement")) {
    document.querySelector("#announcement-copy").textContent = content.announcement;
  }
  if (Object.prototype.hasOwnProperty.call(content, "hero_title")) {
    document.querySelector("#hero-title-main").textContent = content.hero_title;
  }
  if (Object.prototype.hasOwnProperty.call(content, "hero_title_accent")) {
    document.querySelector("#hero-title-accent").textContent = content.hero_title_accent;
  }
  if (Object.prototype.hasOwnProperty.call(content, "hero_description")) {
    document.querySelector("#hero-description").textContent = content.hero_description;
  }
  if (Object.prototype.hasOwnProperty.call(content, "founder_name")) {
    document.querySelector("#founder-name").textContent = content.founder_name;
  }

  [
    ["founder-intro", "founder_intro"],
    ["founder-bio", "founder_bio"],
    ["founder-vision", "founder_vision"],
    ["founder-mission", "founder_mission"],
    ["founder-goals", "founder_goals"]
  ].forEach(([fieldId, key]) => {
    const field = document.getElementById(fieldId);
    field.value = content[key] || "";
  });

  if (promotion) {
    document.querySelector("#offer-title").textContent = promotion.title;
    document.querySelector("#offer-description").textContent = promotion.description;
    document.querySelector(".offer-footnote").textContent = "Offer details are managed by AJ Accessories.";
  }
  const offerArt = document.querySelector(".offer-art");
  const offerImage = offerArt.querySelector(".offer-promotion-image");
  if (promotion?.image_url) {
    const image = offerImage || document.createElement("img");
    image.className = "offer-promotion-image";
    image.alt = "";
    image.src = promotion.image_url;
    image.loading = "lazy";
    image.hidden = false;
    prepareImage(image);
    if (!offerImage) offerArt.prepend(image);
  } else if (offerImage) {
    offerImage.remove();
  }
  renderPaymentDetails(content);
}

async function loadStoreData() {
  if (!client) {
    document.querySelector("#store-data-status").textContent = window.ajSupabaseError || "Store connection is not configured.";
    return;
  }
  document.querySelector("#store-data-status").textContent = "Loading the AJ collection…";
  const [productResult, categoryResult, contentResult, offerResult] = await Promise.all([
    client.from("products").select("id, name, description, category_slug, price_pkr, stock, image_url, is_active").order("created_at", { ascending: true }),
    client.from("categories").select("slug, name, image_url, is_active, sort_order").order("sort_order", { ascending: true }),
    client.from("site_content").select("key, value"),
    client.from("promotions").select("title, description, image_url").eq("is_active", true).order("created_at", { ascending: false }).limit(1).maybeSingle()
  ]);
  const failed = [productResult, categoryResult, contentResult, offerResult].find((result) => result.error);
  if (failed) throw failed.error;

  products = productResult.data || [];
  categories = categoryResult.data || [];
  renderCategories();
  renderFilters();
  renderProducts();
  const content = Object.fromEntries((contentResult.data || []).map((row) => [row.key, row.value]));
  applyStoreContent(content, offerResult.data);
  document.querySelector("#store-data-status").textContent = "Inventory and prices are managed by AJ Accessories.";
  document.querySelector(".placeholder-note").hidden = true;
}

function updateCart() {
  const itemCount = [...cart.values()].reduce((total, item) => total + item.quantity, 0);
  const hasPrices = [...cart.values()].every((item) => Number(item.product?.price_pkr) > 0);
  const subtotal = [...cart.values()].reduce((total, item) => total + (Number(item.product?.price_pkr) || 0) * item.quantity, 0);
  cartCount.textContent = String(itemCount);
  cartButton.setAttribute("aria-label", `Open shopping bag, ${itemCount} ${itemCount === 1 ? "item" : "items"}`);
  document.querySelector(".cart-heading-count").textContent = `(${itemCount})`;
  cartItemsContainer.replaceChildren();
  cart.forEach((item, productId) => {
    const product = item.product || {};
    const row = document.createElement("article");
    row.className = "cart-item";
    const image = document.createElement("img");
    image.className = "cart-item-image";
    image.src = product.image_url || "";
    image.alt = "";
    prepareImage(image);
    const details = document.createElement("div");
    const title = document.createElement("p");
    title.className = "cart-item-name";
    title.textContent = product.name || "Unavailable product";
    const price = document.createElement("p");
    price.className = "cart-item-price";
    price.textContent = Number(product.price_pkr) > 0 ? `${formatPrice(product.price_pkr)} · Qty ${item.quantity}` : `Price unavailable · Qty ${item.quantity}`;
    const quantityControls = document.createElement("div");
    quantityControls.className = "cart-quantity";
    [["decrease", "−"], ["increase", "+" ]].forEach(([action, label]) => {
      const control = document.createElement("button");
      control.type = "button";
      control.dataset.cartAction = action;
      control.dataset.productId = productId;
      control.setAttribute("aria-label", action === "decrease" ? `Decrease quantity of ${product.name || "item"}` : `Increase quantity of ${product.name || "item"}`);
      control.textContent = label;
      if (action === "increase" && item.quantity >= (Number(product.stock) || 0)) control.disabled = true;
      quantityControls.append(control);
    });
    details.append(title, price, quantityControls);

    const remove = document.createElement("button");
    remove.className = "cart-item-remove";
    remove.type = "button";
    remove.dataset.cartAction = "remove";
    remove.dataset.productId = productId;
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove ${product.name || "item"} from bag`);
    row.append(image, details, remove);
    cartItemsContainer.append(row);
  });

  const isEmpty = itemCount === 0;
  cartEmpty.hidden = !isEmpty;
  cartEmptySignin.hidden = Boolean(currentSession);
  cartSummary.hidden = isEmpty;
  document.querySelector("#cart-pricing").textContent = hasPrices ? formatPrice(subtotal) : "To be confirmed";
}

async function loadCart() {
  if (!client || !currentSession) {
    cart.clear();
    updateCart();
    return;
  }
  const { data, error } = await client.from("cart_items")
    .select("product_id, quantity, products(id, name, image_url, price_pkr, stock, is_active)")
    .eq("user_id", currentSession.user.id);
  if (error) throw error;
  cart.clear();
  (data || []).forEach((item) => {
    cart.set(item.product_id, { quantity: item.quantity, product: item.products || null });
  });
  updateCart();
}

async function addToCart(productId) {
  if (!currentSession) {
    pendingProductId = productId;
    openAuthDialog("Sign in to add items to your bag.");
    return;
  }
  const product = products.find((entry) => entry.id === productId);
  if (!product || !product.is_active) {
    return showToast("That product is no longer available. Refresh the collection and try again.");
  }
  if (product.price_pkr === null || Number(product.price_pkr) <= 0) {
    return showToast("This product needs a confirmed price before it can be added.");
  }
  const existingQuantity = cart.get(productId)?.quantity || 0;
  if (existingQuantity >= product.stock) return showToast("There is no more stock available for this item.");
  const { error } = await client.from("cart_items").upsert({
    user_id: currentSession.user.id,
    product_id: productId,
    quantity: existingQuantity + 1
  }, { onConflict: "user_id,product_id" });
  if (error) return reportStoreError("Could not add that item to your bag.", error);
  await loadCart();
  showToast(`${product.name} added to your bag.`);
}

async function changeCartItem(productId, action) {
  const item = cart.get(productId);
  if (!item || !currentSession) return;
  let quantity = item.quantity;
  if (action === "remove" || (action === "decrease" && quantity <= 1)) {
    const { error } = await client.from("cart_items").delete()
      .eq("user_id", currentSession.user.id).eq("product_id", productId);
    if (error) return reportStoreError("Could not remove that item.", error);
  } else {
    quantity += action === "increase" ? 1 : -1;
    const product = item.product;
    if (action === "increase" && (!product || quantity > product.stock)) {
      return showToast("There is no more stock available for this item.");
    }
    const { error } = await client.from("cart_items").update({ quantity })
      .eq("user_id", currentSession.user.id).eq("product_id", productId);
    if (error) return reportStoreError("Could not update that quantity.", error);
  }
  await loadCart();
}

function openCart() {
  cartBackdrop.hidden = false;
  window.requestAnimationFrame(() => cartBackdrop.classList.add("is-visible"));
  cartPanel.classList.add("is-open");
  cartPanel.setAttribute("aria-hidden", "false");
  cartButton.setAttribute("aria-expanded", "true");
  document.body.classList.add("cart-open");
  cartClose.focus();
  loadCart().catch((error) => reportStoreError("Could not load your bag.", error));
}

function closeCart({ restoreFocus = true } = {}) {
  cartPanel.classList.remove("is-open");
  cartPanel.setAttribute("aria-hidden", "true");
  cartBackdrop.classList.remove("is-visible");
  cartButton.setAttribute("aria-expanded", "false");
  document.body.classList.remove("cart-open");
  window.setTimeout(() => {
    if (!cartPanel.classList.contains("is-open")) cartBackdrop.hidden = true;
  }, 260);
  if (restoreFocus) cartButton.focus();
}

function setAuthMode(mode) {
  authMode = mode;
  const isSignup = mode === "signup";
  document.querySelector("#auth-title").textContent = isSignup ? "Create your account" : "Welcome back";
  document.querySelector("#auth-description").textContent = isSignup
    ? "Create an account to save your bag and continue to checkout."
    : "Sign in to save your bag and continue to checkout.";
  document.querySelector("#auth-submit").textContent = isSignup ? "Create account" : "Sign in";
  document.querySelector("#auth-password").autocomplete = isSignup ? "new-password" : "current-password";
  document.querySelector("#auth-password-label").hidden = false;
  document.querySelector("#auth-password").hidden = false;
  document.querySelector("#auth-submit").hidden = false;
  document.querySelector("#auth-switch").hidden = false;
  document.querySelector("#auth-extra-actions").hidden = isSignup;
  document.querySelector(".google-signin-button").hidden = false;
  document.querySelector(".auth-divider").hidden = false;
  document.querySelector("#auth-login-code-panel").hidden = true;
  document.querySelector("#auth-reset-panel").hidden = true;
  authStatus.textContent = "";
  authStatus.classList.remove("is-error");
}

function openAuthDialog(message = "") {
  if (!client) return showToast(window.ajSupabaseError || "Account sign-in is unavailable.");
  setAuthMode("signin");
  authStatus.textContent = message;
  authStatus.classList.remove("is-error");
  authDialog.showModal();
  document.querySelector("#auth-email").focus();
}

async function syncAuthSession(session) {
  if (!session) {
    currentSession = null;
    currentSessionToken = null;
    accountButton.setAttribute("aria-label", "Sign in to your account");
    accountButton.querySelector(".account-label").textContent = "Login";
    accountButton.classList.remove("is-authenticated");
    pendingProductId = null;
    cart.clear();
    updateCart();
    return;
  }

  if (currentSession && currentSession.user.id === session.user.id && currentSessionToken === session.access_token) return;
  const sameUser = currentSession?.user.id === session.user.id;
  currentSession = null;
  currentSessionToken = null;
  accountButton.setAttribute("aria-label", "Sign in to your account");
    accountButton.querySelector(".account-label").textContent = "Login";
  accountButton.classList.remove("is-authenticated");
  if (!sameUser) {
    cart.clear();
    updateCart();
  }
  if (authDialog.open) authDialog.close();
  currentSession = session;
  currentSessionToken = session.access_token;
  accountButton.setAttribute("aria-label", session ? "Sign out of your account" : "Sign in to your account");
  accountButton.querySelector(".account-label").textContent = session ? "Sign out" : "Login";
  accountButton.classList.toggle("is-authenticated", Boolean(session));
  await loadCart();
  if (pendingProductId) {
    const productId = pendingProductId;
    pendingProductId = null;
    await addToCart(productId);
  }
}

function customerPaymentStatus(order) {
  if (order.payment_method === "cash_on_delivery") return order.payment_status === "approved" ? "Paid" : "Due on delivery";
  if (order.payment_status === "approved") return "Payment verified";
  if (order.payment_status === "rejected") return "Payment not approved";
  return "Payment under review";
}

function customerOrderStatus(order) {
  if (order.payment_method === "cash_on_delivery") return order.payment_status === "approved" ? "Payment collected" : "Order received";
  if (order.payment_status === "approved") return "Payment verified";
  if (order.payment_status === "rejected") return "Payment not approved";
  return "Payment under review";
}

function renderCustomerOrder(order, items) {
  const card = document.createElement("article");
  card.className = "customer-order-card";

  const heading = document.createElement("div");
  heading.className = "customer-order-heading";
  const title = document.createElement("h3");
  title.textContent = `Order ${order.id.slice(0, 8).toUpperCase()}`;
  const status = document.createElement("span");
  status.className = `customer-order-status status-${order.payment_status}`;
  status.textContent = customerOrderStatus(order);
  heading.append(title, status);

  const summary = document.createElement("p");
  summary.className = "customer-order-summary";
  summary.textContent = `${new Date(order.created_at).toLocaleString()} · ${formatPrice(order.total_pkr)}`;

  const payment = document.createElement("p");
  payment.className = "customer-order-payment";
  const method = order.payment_method === "cash_on_delivery" ? "Cash on delivery" : "Online payment";
  payment.textContent = `${method} · ${customerPaymentStatus(order)}`;

  const itemList = document.createElement("ul");
  itemList.className = "customer-order-items";
  items.forEach((item) => {
    const entry = document.createElement("li");
    entry.textContent = `${item.product_name} × ${item.quantity}`;
    itemList.append(entry);
  });

  card.append(heading, summary, payment, itemList);
  if (order.payment_method === "manual_online" && ["approved", "rejected"].includes(order.payment_status)) {
    const resultLink = document.createElement("a");
    const resultPage = order.payment_status === "approved" ? "payment-success.html" : "payment-issue.html";
    resultLink.className = "button button-outline customer-payment-result";
    resultLink.href = `${resultPage}?order_id=${encodeURIComponent(order.id)}`;
    resultLink.textContent = order.payment_status === "approved" ? "View payment confirmation" : "View payment update";
    card.append(resultLink);
  }
  return card;
}

async function loadMyOrders() {
  if (!currentSession) {
    ordersStatus.textContent = "Sign in to view your orders.";
    myOrdersList.replaceChildren();
    return;
  }
  ordersStatus.textContent = "Loading your order history…";
  ordersStatus.classList.remove("is-error");
  const { data: orders, error } = await client.from("orders")
    .select("*").order("created_at", { ascending: false }).limit(50);
  if (error) throw error;

  myOrdersList.replaceChildren();
  if (!orders.length) {
    ordersStatus.textContent = "Your order and payment details will appear here after your first purchase.";
    return;
  }

  const orderIds = orders.map((order) => order.id);
  const { data: items, error: itemsError } = await client.from("order_items").select("*").in("order_id", orderIds);
  if (itemsError) throw itemsError;

  orders.forEach((order) => {
    myOrdersList.append(renderCustomerOrder(
      order,
      items.filter((item) => item.order_id === order.id)
    ));
  });
  ordersStatus.textContent = "This page shows your order and payment status.";
}

function openMyOrders() {
  if (!currentSession) return openAuthDialog("Sign in to view your order status.");
  ordersDialog.showModal();
  loadMyOrders().catch((error) => {
    ordersStatus.textContent = error.message || "Could not load your orders.";
    ordersStatus.classList.add("is-error");
  });
}

async function submitOrder(event) {
  event.preventDefault();
  if (!currentSession) {
    closeCart({ restoreFocus: false });
    openAuthDialog("Sign in before placing your order.");
    return;
  }
  const button = document.querySelector("#checkout-form button[type=submit]");
  const status = document.querySelector("#checkout-status");
  button.disabled = true;
  status.textContent = "Submitting your order…";
  status.classList.remove("is-error");
  let uploadedProofPath = null;
  try {
    const paymentMethod = document.querySelector('input[name="payment_method"]:checked')?.value;
    if (!paymentMethod) throw new Error("Choose a payment method.");

    if (paymentMethod === "manual_online") {
      const file = paymentProofInput.files[0];
      if (!file) throw new Error("Upload a screenshot of your payment.");
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        throw new Error("Use a JPG, PNG, or WebP payment screenshot.");
      }
      if (file.size < 1 || file.size > PAYMENT_PROOF_MAX_BYTES) {
        throw new Error("The payment screenshot must be smaller than 8 MB.");
      }
      const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[file.type];
      uploadedProofPath = `${currentSession.user.id}/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await client.storage.from("payment-proofs")
        .upload(uploadedProofPath, file, { contentType: file.type, upsert: false });
      if (uploadError) throw uploadError;
    }

    const { data, error } = await client.rpc("place_order", {
      p_shipping_name: formValue("#shipping-name"),
      p_shipping_phone: formValue("#shipping-phone"),
      p_shipping_address: formValue("#shipping-address"),
      p_payment_method: paymentMethod,
      p_payment_reference: paymentMethod === "manual_online" ? formValue("#payment-reference") : "",
      p_payment_proof_path: uploadedProofPath
    });
    if (error) throw error;

    document.querySelector("#checkout-dialog").close();
    document.querySelector("#checkout-form").reset();
    updateCheckoutPaymentUI();
    status.textContent = "";
    const orderNumber = String(data).slice(0, 8).toUpperCase();
    showToast(paymentMethod === "manual_online"
      ? `Order ${orderNumber} received. Payment is pending review.`
      : `Order ${orderNumber} placed. Thank you!`);
    await loadCart().catch((error) => reportStoreError("Order placed, but your bag could not refresh.", error));
    openMyOrders();
  } catch (error) {
    if (uploadedProofPath) {
      let cleanupMessage = "";
      try {
        const { error: cleanupError } = await client.storage.from("payment-proofs").remove([uploadedProofPath]);
        if (cleanupError) throw cleanupError;
      } catch (cleanupError) {
        cleanupMessage = ` Receipt cleanup also failed: ${cleanupError.message || "unknown storage error"}`;
      }
      error = new Error(`${error.message || "Order could not be submitted."}${cleanupMessage}`);
    }
    status.textContent = error.message || "Could not submit your order.";
    status.classList.add("is-error");
  } finally {
    button.disabled = false;
  }
}

function setStoreDataError(error) {
  const status = document.querySelector("#store-data-status");
  const details = error?.message ? ` ${error.message}` : "";
  status.textContent = `The catalog could not be loaded. Check Supabase setup.${details}`;
}

searchInput.addEventListener("input", filterProducts);
searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  filterProducts();
  document.querySelector("#featured").scrollIntoView({ behavior: "smooth" });
});

categoryGrid.addEventListener("click", (event) => {
  const link = event.target.closest("[data-category-link]");
  if (!link) return;
  const category = categories.find((entry) => entry.slug === link.dataset.categoryLink);
  selectCategory(category?.slug || "All");
});

productGrid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-add-product]");
  if (!button || button.disabled) return;
  const productId = button.closest(".product-card")?.dataset.productId || button.dataset.addProduct;
  if (!currentSession) {
    pendingProductId = productId;
    openAuthDialog("Sign in to add items to your bag.");
    return;
  }
  addToCart(productId).catch((error) => reportStoreError("Could not add that item to your bag.", error));
});

cartItemsContainer.addEventListener("click", (event) => {
  const button = event.target.closest("[data-cart-action]");
  if (!button) return;
  changeCartItem(button.dataset.productId, button.dataset.cartAction)
    .catch((error) => reportStoreError("Could not update your bag.", error));
});

cartButton.addEventListener("click", openCart);
ordersButton.addEventListener("click", openMyOrders);
cartClose.addEventListener("click", () => closeCart());
cartBackdrop.addEventListener("click", () => closeCart({ restoreFocus: false }));
document.querySelector("#cart-empty-signin").addEventListener("click", () => {
  closeCart({ restoreFocus: false });
  openAuthDialog();
});
document.querySelector(".cart-shop-link").addEventListener("click", () => closeCart({ restoreFocus: false }));
document.querySelector(".checkout-button").addEventListener("click", () => {
  if (!currentSession) {
    closeCart({ restoreFocus: false });
    openAuthDialog("Sign in before checkout.");
    return;
  }
  if (!cart.size) return showToast("Your bag is empty.");
  if ([...cart.values()].some((item) => !item.product || Number(item.product.price_pkr) <= 0)) {
    return showToast("A product is no longer available or needs a confirmed price.");
  }
  closeCart({ restoreFocus: false });
  document.querySelector("#checkout-dialog").showModal();
});
document.querySelectorAll('input[name="payment_method"]').forEach((input) => {
  input.addEventListener("change", updateCheckoutPaymentUI);
});
document.querySelector("#checkout-form").addEventListener("submit", (event) => {
  submitOrder(event).catch((error) => {
    const status = document.querySelector("#checkout-status");
    status.textContent = error.message || "Could not submit your order.";
    status.classList.add("is-error");
  });
});

accountButton.addEventListener("click", async () => {
  navigation.classList.remove("is-open");
  menuToggle.setAttribute("aria-expanded", "false");
  menuToggle.setAttribute("aria-label", "Open menu");
  if (!currentSession) return openAuthDialog();
  if (!window.confirm("Sign out of your AJ Accessories account?")) return;
  try {
    const { error } = await client.auth.signOut();
    if (error) reportStoreError("Could not sign out.", error);
  } catch (error) {
    reportStoreError("Could not sign out.", error);
  }
});

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!client) return showToast(window.ajSupabaseError || "Account sign-in is unavailable.");
  const submitButton = document.querySelector("#auth-submit");
  const switchButton = document.querySelector("#auth-switch");
  const requestMode = authMode;
  submitButton.disabled = true;
  switchButton.disabled = true;
  authStatus.textContent = requestMode === "signup" ? "Creating your account…" : "Signing in…";
  authStatus.classList.remove("is-error");
  const slowRequestTimer = window.setTimeout(() => {
    authStatus.textContent = "Still waiting for Supabase. This request will time out shortly.";
  }, 10000);
  let authRequestTimeout;
  let result;
  try {
    const email = formValue("#auth-email");
    const password = document.querySelector("#auth-password").value;
    const authRequest = requestMode === "signup"
      ? client.auth.signUp({ email, password })
      : client.auth.signInWithPassword({ email, password });
    const timeoutRequest = new Promise((_, reject) => {
      authRequestTimeout = window.setTimeout(() => {
        reject(new Error(
          "Supabase did not finish responding within 20 seconds. If this was sign-up, check your email before retrying; the account may still have been created."
        ));
      }, AUTH_REQUEST_TIMEOUT_MS);
    });
    result = await Promise.race([authRequest, timeoutRequest]);
  } catch (error) {
    authStatus.textContent = error.message || "Account request failed.";
    authStatus.classList.add("is-error");
    return;
  } finally {
    window.clearTimeout(slowRequestTimer);
    window.clearTimeout(authRequestTimeout);
    submitButton.disabled = false;
    switchButton.disabled = false;
  }
  if (result.error) {
    authStatus.textContent = result.error.message;
    authStatus.classList.add("is-error");
    return;
  }
  if (requestMode === "signup" && !result.data.session) {
    authStatus.textContent = "Check your email to confirm your account, then sign in.";
    return;
  }
  if (!result.data.session) {
    authStatus.textContent = "Sign-in did not return an active session. Please try again.";
    authStatus.classList.add("is-error");
    return;
  }
  try {
    await syncAuthSession(result.data.session);
    if (currentSession) showToast(requestMode === "signup" ? "Account created and verified." : "You are signed in.");
  } catch (error) {
    reportStoreError("Sign-in verification failed.", error);
  }
});

document.querySelector("#auth-switch").addEventListener("click", () => {
  setAuthMode(authMode === "signin" ? "signup" : "signin");
});

function showEmailCodeFlow(panelId, statusMessage) {
  document.querySelector("#auth-password-label").hidden = true;
  document.querySelector("#auth-password").hidden = true;
  document.querySelector("#auth-submit").hidden = true;
  document.querySelector("#auth-switch").hidden = true;
  document.querySelector("#auth-extra-actions").hidden = true;
  document.querySelector(".google-signin-button").hidden = true;
  document.querySelector(".auth-divider").hidden = true;
  document.querySelector("#auth-login-code-panel").hidden = panelId !== "auth-login-code-panel";
  document.querySelector("#auth-reset-panel").hidden = panelId !== "auth-reset-panel";
  authStatus.textContent = statusMessage;
  authStatus.classList.remove("is-error");
}

document.querySelector("#auth-email-code").addEventListener("click", async () => {
  if (!client) return showToast(window.ajSupabaseError || "Account sign-in is unavailable.");
  const email = formValue("#auth-email");
  if (!email) {
    authStatus.textContent = "Enter your email address first.";
    authStatus.classList.add("is-error");
    document.querySelector("#auth-email").focus();
    return;
  }
  const button = document.querySelector("#auth-email-code");
  button.disabled = true;
  authStatus.textContent = "Sending your sign-in code…";
  authStatus.classList.remove("is-error");
  try {
    const { error } = await client.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false }
    });
    if (error) throw error;
    showEmailCodeFlow("auth-login-code-panel", "Check your inbox for a 6-digit sign-in code.");
    document.querySelector("#auth-login-code").focus();
  } catch (error) {
    authStatus.textContent = error.message || "Could not send the sign-in code.";
    authStatus.classList.add("is-error");
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#auth-verify-login-code").addEventListener("click", async () => {
  const email = formValue("#auth-email");
  const token = formValue("#auth-login-code");
  const button = document.querySelector("#auth-verify-login-code");
  if (!/^\d{6}$/.test(token)) {
    authStatus.textContent = "Enter the 6-digit code from your email.";
    authStatus.classList.add("is-error");
    return;
  }
  button.disabled = true;
  authStatus.textContent = "Verifying your code…";
  authStatus.classList.remove("is-error");
  try {
    const { data, error } = await client.auth.verifyOtp({ email, token, type: "email" });
    if (error) throw error;
    if (!data.session) throw new Error("The code was accepted but no sign-in session was returned. Please try again.");
    await syncAuthSession(data.session);
    showToast("You are signed in.");
  } catch (error) {
    authStatus.textContent = error.message || "The code could not be verified.";
    authStatus.classList.add("is-error");
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#auth-forgot-password").addEventListener("click", async () => {
  if (!client) return showToast(window.ajSupabaseError || "Password recovery is unavailable.");
  const email = formValue("#auth-email");
  if (!email) {
    authStatus.textContent = "Enter your email address first.";
    authStatus.classList.add("is-error");
    document.querySelector("#auth-email").focus();
    return;
  }
  const button = document.querySelector("#auth-forgot-password");
  button.disabled = true;
  authStatus.textContent = "Sending your password reset link…";
  authStatus.classList.remove("is-error");
  try {
    const redirectTo = new URL(window.location.pathname, window.location.origin).href;
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw error;
    authStatus.textContent = "If an account exists for that email, a password reset link has been sent. Open it on this device to choose a new password.";
  } catch (error) {
    authStatus.textContent = error.message || "Could not send a password reset link.";
    authStatus.classList.add("is-error");
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#auth-save-password").addEventListener("click", async () => {
  const password = document.querySelector("#auth-new-password").value;
  const button = document.querySelector("#auth-save-password");
  if (password.length < 8) {
    authStatus.textContent = "Your new password must be at least 8 characters.";
    authStatus.classList.add("is-error");
    return;
  }
  button.disabled = true;
  authStatus.textContent = "Updating your password…";
  authStatus.classList.remove("is-error");
  try {
    const { error } = await client.auth.updateUser({ password });
    if (error) throw error;
    await client.auth.signOut();
    document.querySelector("#auth-new-password").value = "";
    setAuthMode("signin");
    authStatus.textContent = "Your password has been reset. Sign in with your new password.";
  } catch (error) {
    authStatus.textContent = error.message || "Password reset failed. Open a fresh reset link and try again.";
    authStatus.classList.add("is-error");
  } finally {
    button.disabled = false;
  }
});

googleSignInButton.addEventListener("click", async () => {
  if (!client) return showToast(window.ajSupabaseError || "Account sign-in is unavailable.");
  googleSignInButton.disabled = true;
  authStatus.textContent = "Connecting to Google…";
  authStatus.classList.remove("is-error");
  try {
    const { error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: new URL(window.location.pathname, window.location.origin).href
      }
    });
    if (error) throw error;
  } catch (error) {
    authStatus.textContent = `Google sign-in failed. ${error.message || "Please try again."}`;
    authStatus.classList.add("is-error");
    googleSignInButton.disabled = false;
  }
});

document.querySelectorAll("[data-close-dialog]").forEach((button) => {
  button.addEventListener("click", () => document.getElementById(button.dataset.closeDialog).close());
});

menuToggle.addEventListener("click", () => {
  const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!isOpen));
  menuToggle.setAttribute("aria-label", isOpen ? "Open menu" : "Close menu");
  navigation.classList.toggle("is-open", !isOpen);
});

navigation.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    navigation.classList.remove("is-open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Open menu");
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (cartPanel.classList.contains("is-open")) closeCart();
    navigation.classList.remove("is-open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Open menu");
  }
});

newsletterForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!newsletterForm.reportValidity()) return;
  newsletterMessage.textContent = "Thanks for your interest — newsletter signup is a demo and is not connected yet.";
  newsletterForm.reset();
});

document.querySelector("#current-year").textContent = String(new Date().getFullYear());
renderPaymentDetails({});
updateCheckoutPaymentUI();
updateCart();

if (client) {
  loadStoreData().catch(setStoreDataError);
  client.auth.onAuthStateChange((event, session) => {
    window.setTimeout(() => {
      syncAuthSession(session).then(() => {
        if (event === "PASSWORD_RECOVERY") {
          setAuthMode("signin");
          document.querySelector("#auth-title").textContent = "Choose a new password";
          document.querySelector("#auth-description").textContent = "Your reset link is verified. Set a new password to finish recovering your account.";
          showEmailCodeFlow("auth-reset-panel", "Enter a new password below.");
          authDialog.showModal();
          document.querySelector("#auth-new-password").focus();
        }
      }).catch((error) => reportStoreError("Could not load your account.", error));
    }, 0);
  });
  client.auth.getSession().then(({ data, error }) => {
    if (error) return reportStoreError("Could not restore your sign-in session.", error);
    return syncAuthSession(data.session);
  }).catch((error) => reportStoreError("Could not restore your sign-in session.", error));
}

if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches && "IntersectionObserver" in window) {
  const revealTargets = document.querySelectorAll(
    ".categories-section, .featured-section, .offer-section, .about-section, .founder-page, .testimonials-section, .newsletter-section"
  );
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-revealed");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1 });

  revealTargets.forEach((section) => {
    section.classList.add("reveal-on-scroll");
    revealObserver.observe(section);
  });
}

const founderPage = document.querySelector(".founder-page");
const portraitStage = document.querySelector("#founder-portrait");

if (founderPage && portraitStage && "IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const portraitFrame = portraitStage.querySelector("[data-tilt-target]");
  const parallaxElements = [...portraitStage.querySelectorAll("[data-parallax]")];
  const animationController = new AbortController();
  let founderIsVisible = false;
  let scrollFrame = 0;
  let pointerFrame = 0;
  let pointerPosition = null;
  let pointerIsActive = false;

  function setPortraitTilt(rotateX, rotateY) {
    portraitFrame.style.setProperty("--portrait-rotate-x", `${rotateX.toFixed(2)}deg`);
    portraitFrame.style.setProperty("--portrait-rotate-y", `${rotateY.toFixed(2)}deg`);
  }

  function resetPortrait() {
    pointerPosition = null;
    pointerIsActive = false;
    setPortraitTilt(0, 0);
    parallaxElements.forEach((element) => {
      element.style.setProperty("--parallax-x", "0px");
      element.style.setProperty("--parallax-y", "0px");
    });
    portraitStage.classList.remove("is-pointer-active");
  }

  function updatePointerPortrait() {
    pointerFrame = 0;
    if (!pointerPosition) return;

    const bounds = portraitStage.getBoundingClientRect();
    const x = Math.max(-1, Math.min(1, ((pointerPosition.x - bounds.left) / bounds.width - 0.5) * 2));
    const y = Math.max(-1, Math.min(1, ((pointerPosition.y - bounds.top) / bounds.height - 0.5) * 2));
    setPortraitTilt(-y * 6, x * 7);
    pointerIsActive = true;
    portraitStage.classList.add("is-pointer-active");

    parallaxElements.forEach((element) => {
      const depth = Number(element.dataset.parallax);
      element.style.setProperty("--parallax-x", `${(x * depth * 9).toFixed(1)}px`);
      element.style.setProperty("--parallax-y", `${(y * depth * 9).toFixed(1)}px`);
    });
  }

  function handlePortraitPointer(event) {
    if (event.pointerType !== "mouse") return;
    pointerPosition = { x: event.clientX, y: event.clientY };
    if (!pointerFrame) pointerFrame = window.requestAnimationFrame(updatePointerPortrait);
  }

  function updateScrollPortrait() {
    scrollFrame = 0;
    if (!founderIsVisible || pointerIsActive) return;

    const bounds = portraitStage.getBoundingClientRect();
    const progress = Math.max(0, Math.min(1, (window.innerHeight - bounds.top) / (window.innerHeight + bounds.height)));
    const rotateX = Math.sin(progress * Math.PI) * 3;
    const rotateY = Math.cos(progress * Math.PI) * 3.5;
    setPortraitTilt(rotateX, rotateY);
  }

  function scheduleScrollPortrait() {
    if (founderIsVisible && !scrollFrame) {
      scrollFrame = window.requestAnimationFrame(updateScrollPortrait);
    }
  }

  portraitStage.addEventListener("pointermove", handlePortraitPointer, {
    passive: true,
    signal: animationController.signal
  });
  portraitStage.addEventListener("pointerleave", (event) => {
    if (event.pointerType !== "mouse") return;
    if (pointerFrame) window.cancelAnimationFrame(pointerFrame);
    pointerFrame = 0;
    resetPortrait();
  }, {
    passive: true,
    signal: animationController.signal
  });
  window.addEventListener("scroll", scheduleScrollPortrait, {
    passive: true,
    signal: animationController.signal
  });
  window.addEventListener("resize", scheduleScrollPortrait, {
    passive: true,
    signal: animationController.signal
  });

  const portraitObserver = new IntersectionObserver(([entry]) => {
    founderIsVisible = entry.isIntersecting;
    if (founderIsVisible) scheduleScrollPortrait();
    else resetPortrait();
  }, { rootMargin: "80px 0px", threshold: 0 });
  portraitObserver.observe(founderPage);

  window.addEventListener("pagehide", () => {
    portraitObserver.disconnect();
    animationController.abort();
    if (scrollFrame) window.cancelAnimationFrame(scrollFrame);
    if (pointerFrame) window.cancelAnimationFrame(pointerFrame);
  }, { once: true, signal: animationController.signal });
}
