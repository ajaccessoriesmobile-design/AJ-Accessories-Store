const client = window.ajSupabase;
const mfaGate = window.ajAuthenticatorMfa;
const loginCard = document.querySelector("#admin-login-card");
const dashboard = document.querySelector("#admin-dashboard");
const loginNotice = document.querySelector("#admin-login-notice");
const adminNotice = document.querySelector("#admin-notice");
const signOutButton = document.querySelector("#admin-signout");
const productForm = document.querySelector("#product-form");
const categoryForm = document.querySelector("#category-form");
const contentForm = document.querySelector("#content-form");
const promotionForm = document.querySelector("#promotion-form");
const paymentSettingsForm = document.querySelector("#payment-settings-form");
const paymentQrFileInput = document.querySelector("#admin-payment-qr-file");
const PAYMENT_QR_MAX_BYTES = 20 * 1024 * 1024;
let savedPaymentQrPath = "";
let savedPaymentQrUrl = "";
let pendingQrPreviewUrl = "";

const contentFields = [
  ["announcement", "Announcement bar", false],
  ["hero_title", "Hero heading, first line", false],
  ["hero_title_accent", "Hero heading, accent line", false],
  ["hero_description", "Hero description", true],
  ["founder_name", "Founder name", false],
  ["founder_intro", "Founder introduction", true],
  ["founder_bio", "About me", true],
  ["founder_vision", "My vision", true],
  ["founder_mission", "My mission", true],
  ["founder_goals", "My goals", true]
];

function showNotice(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("is-error", isError);
}

function reportError(element, error, fallback) {
  showNotice(element, error?.message ? `${fallback} ${error.message}` : fallback, true);
}

function guardAdminAction(action, fallback) {
  return (...args) => {
    Promise.resolve().then(() => action(...args)).catch((error) => {
      reportError(adminNotice, error, fallback);
    });
  };
}

function guardAdminSubmit(action, fallback) {
  return (event) => {
    event.preventDefault();
    guardAdminAction(() => action(event), fallback)();
  };
}

function setAuthenticatedView(session, isAdmin) {
  loginCard.hidden = Boolean(isAdmin);
  dashboard.hidden = !isAdmin;
  signOutButton.hidden = !session;
  if (isAdmin && session) {
    document.querySelector("#admin-user-email").textContent = session.user.email || "";
    showNotice(loginNotice, "");
  }
}

function slugify(value) {
  return value.trim().toLocaleLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function makeRecordRow(title, detail, actions = []) {
  const row = document.createElement("article");
  row.className = "admin-record";
  const body = document.createElement("div");
  const heading = document.createElement("strong");
  heading.textContent = title;
  const summary = document.createElement("p");
  summary.textContent = detail;
  body.append(heading, summary);
  row.append(body);
  const actionGroup = document.createElement("div");
  actionGroup.className = "admin-record-actions";
  actions.forEach(({ label, onClick, danger = false }) => {
    const button = document.createElement("button");
    button.className = danger ? "admin-text-button is-danger" : "admin-text-button";
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", guardAdminAction(onClick, "The requested change failed."));
    actionGroup.append(button);
  });
  if (actions.length) row.append(actionGroup);
  return row;
}

function formValue(selector) {
  return document.querySelector(selector).value.trim();
}

function resetProductForm() {
  productForm.reset();
  document.querySelector("#product-id").value = "";
  document.querySelector("#product-stock").value = "0";
  document.querySelector("#product-active").checked = true;
  document.querySelector("#product-form-heading").textContent = "Add a product";
  document.querySelector("#product-cancel").hidden = true;
}

function resetCategoryForm() {
  categoryForm.reset();
  document.querySelector("#category-id").value = "";
  document.querySelector("#category-active").checked = true;
  document.querySelector("#category-cancel").hidden = true;
}

function resetPromotionForm() {
  promotionForm.reset();
  document.querySelector("#promotion-id").value = "";
  document.querySelector("#promotion-active").checked = false;
  document.querySelector("#promotion-cancel").hidden = true;
}

function fillContentFields(values = {}) {
  const fields = document.querySelector("#content-fields");
  fields.replaceChildren();
  contentFields.forEach(([key, label, multiline]) => {
    const wrapper = document.createElement("div");
    wrapper.className = "admin-content-field";
    const fieldLabel = document.createElement("label");
    const id = `content-${key}`;
    fieldLabel.htmlFor = id;
    fieldLabel.textContent = label;
    const field = document.createElement(multiline ? "textarea" : "input");
    field.id = id;
    field.name = key;
    field.maxLength = key === "announcement" ? 180 : 2000;
    if (multiline) field.rows = key === "hero_description" ? 3 : 4;
    field.value = values[key] || "";
    wrapper.append(fieldLabel, field);
    fields.append(wrapper);
  });
}

async function loadCategories() {
  const { data, error } = await client.from("categories")
    .select("id, slug, name, image_url, is_active, sort_order")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw error;

  const categorySelect = document.querySelector("#product-category");
  categorySelect.replaceChildren();
  data.forEach((category) => {
    const option = document.createElement("option");
    option.value = category.slug;
    option.textContent = category.is_active ? category.name : `${category.name} (hidden)`;
    categorySelect.append(option);
  });

  const list = document.querySelector("#admin-categories");
  list.replaceChildren();
  data.forEach((category) => {
    const row = makeRecordRow(
      category.name,
      `${category.slug} · ${category.is_active ? "Visible" : "Hidden"}`,
      [
        {
          label: "Edit",
          onClick: () => {
            document.querySelector("#category-id").value = category.id;
            document.querySelector("#category-name").value = category.name;
            document.querySelector("#category-image").value = category.image_url;
            document.querySelector("#category-active").checked = category.is_active;
            document.querySelector("#category-cancel").hidden = false;
            document.querySelector("#category-name").focus();
          }
        },
        {
          label: category.is_active ? "Hide" : "Show",
          onClick: async () => {
            const { error: updateError } = await client.from("categories")
              .update({ is_active: !category.is_active }).eq("id", category.id);
            if (updateError) return reportError(adminNotice, updateError, "Category update failed.");
            await loadCategories();
            showNotice(adminNotice, "Category visibility updated.");
          }
        },
        {
          label: "Delete",
          danger: true,
          onClick: async () => {
            if (!window.confirm(`Delete category “${category.name}”? Products will need another category.`)) return;
            const { error: deleteError } = await client.from("categories").delete().eq("id", category.id);
            if (deleteError) return reportError(adminNotice, deleteError, "Category deletion failed.");
            await loadCategories();
            await loadProducts();
            showNotice(adminNotice, "Category deleted.");
          }
        }
      ]
    );
    list.append(row);
  });
}

async function loadProducts() {
  const { data, error } = await client.from("products")
    .select("id, name, category_slug, price_pkr, stock, is_active")
    .order("created_at", { ascending: false });
  if (error) throw error;
  const list = document.querySelector("#admin-products");
  list.replaceChildren();
  data.forEach((product) => {
    const price = product.price_pkr === null ? "Price not set" : `PKR ${Number(product.price_pkr).toLocaleString("en-PK")}`;
    const row = makeRecordRow(
      product.name,
      `${product.category_slug || "Uncategorized"} · ${price} · Stock ${product.stock} · ${product.is_active ? "Visible" : "Hidden"}`,
      [
        {
          label: "Edit",
          onClick: async () => {
            const { data: fullProduct, error: detailError } = await client.from("products")
              .select("*").eq("id", product.id).single();
            if (detailError) return reportError(adminNotice, detailError, "Could not load product.");
            document.querySelector("#product-id").value = fullProduct.id;
            document.querySelector("#product-name").value = fullProduct.name;
            document.querySelector("#product-description").value = fullProduct.description;
            document.querySelector("#product-category").value = fullProduct.category_slug || "";
            document.querySelector("#product-price").value = fullProduct.price_pkr ?? "";
            document.querySelector("#product-stock").value = String(fullProduct.stock);
            document.querySelector("#product-image").value = fullProduct.image_url;
            document.querySelector("#product-active").checked = fullProduct.is_active;
            document.querySelector("#product-form-heading").textContent = "Edit product";
            document.querySelector("#product-cancel").hidden = false;
            document.querySelector("#product-name").focus();
          }
        },
        {
          label: product.is_active ? "Hide" : "Show",
          onClick: async () => {
            const { error: updateError } = await client.from("products")
              .update({ is_active: !product.is_active }).eq("id", product.id);
            if (updateError) return reportError(adminNotice, updateError, "Product update failed.");
            await loadProducts();
            showNotice(adminNotice, "Product visibility updated.");
          }
        },
        {
          label: "Delete",
          danger: true,
          onClick: async () => {
            if (!window.confirm(`Delete “${product.name}”?`)) return;
            const { error: deleteError } = await client.from("products").delete().eq("id", product.id);
            if (deleteError) return reportError(adminNotice, deleteError, "Product deletion failed.");
            await loadProducts();
            showNotice(adminNotice, "Product deleted.");
          }
        }
      ]
    );
    list.append(row);
  });
  document.querySelector("#metric-products").textContent = String(data.filter((product) => product.is_active).length);
}

async function loadPromotions() {
  const { data, error } = await client.from("promotions")
    .select("*").order("created_at", { ascending: false });
  if (error) throw error;
  const list = document.querySelector("#admin-promotions");
  list.replaceChildren();
  data.forEach((promotion) => {
    const row = makeRecordRow(
      promotion.title,
      `${promotion.is_active ? "Visible" : "Hidden"} · ${promotion.description || "No description"}`,
      [
        {
          label: "Edit",
          onClick: () => {
            document.querySelector("#promotion-id").value = promotion.id;
            document.querySelector("#promotion-title").value = promotion.title;
            document.querySelector("#promotion-description").value = promotion.description;
            document.querySelector("#promotion-image").value = promotion.image_url;
            document.querySelector("#promotion-active").checked = promotion.is_active;
            document.querySelector("#promotion-cancel").hidden = false;
            document.querySelector("#promotion-title").focus();
          }
        },
        {
          label: "Delete",
          danger: true,
          onClick: async () => {
            if (!window.confirm(`Delete offer “${promotion.title}”?`)) return;
            const { error: deleteError } = await client.from("promotions").delete().eq("id", promotion.id);
            if (deleteError) return reportError(adminNotice, deleteError, "Offer deletion failed.");
            await loadPromotions();
            showNotice(adminNotice, "Offer deleted.");
          }
        }
      ]
    );
    list.append(row);
  });
}

async function loadContent() {
  const { data, error } = await client.from("site_content").select("key, value");
  if (error) throw error;
  const values = Object.fromEntries(data.map((row) => [row.key, row.value]));
  fillContentFields(values);
  document.querySelector("#admin-payment-account-name").value = values.payment_account_name || "";
  document.querySelector("#admin-payment-bank-name").value = values.payment_bank_name || "";
  document.querySelector("#admin-payment-account-number").value = values.payment_account_number || "";
  document.querySelector("#admin-payment-instructions").value = values.payment_instructions || "";
  savedPaymentQrPath = values.payment_qr_path || "";
  savedPaymentQrUrl = savedPaymentQrPath
    ? client.storage.from("payment-qr").getPublicUrl(savedPaymentQrPath).data.publicUrl
    : values.payment_qr_url || "";
  renderPaymentQrPreview(savedPaymentQrUrl);
}

function renderPaymentQrPreview(url) {
  const image = document.querySelector("#admin-payment-qr-preview");
  const status = document.querySelector("#admin-payment-qr-preview-status");
  image.hidden = true;
  status.hidden = !url;
  image.removeAttribute("src");
  if (!url) {
    status.textContent = "No QR image uploaded yet.";
    return;
  }

  status.textContent = "Loading QR preview…";
  image.onload = () => {
    if (image.naturalWidth > 0) {
      image.hidden = false;
      status.hidden = true;
    } else {
      image.onerror();
    }
  };
  image.onerror = () => {
    image.hidden = true;
    status.textContent = "This link is not a direct image. Upload the QR image file to display it at checkout.";
    status.hidden = false;
  };
  image.src = url;
  if (image.complete) {
    if (image.naturalWidth > 0) image.onload();
    else image.onerror();
  }
}

function renderOrder(order, items, email, proofUrl) {
  const card = document.createElement("article");
  card.className = "admin-order-card";
  const heading = document.createElement("div");
  heading.className = "admin-order-heading";
  const title = document.createElement("h3");
  title.textContent = `Order ${order.id.slice(0, 8).toUpperCase()}`;
  const status = document.createElement("span");
  status.className = `admin-status status-${order.payment_status}`;
  const isCashOnDelivery = order.payment_method === "cash_on_delivery";
  const paymentLabels = isCashOnDelivery
    ? { pending: "COD due on delivery", approved: "COD paid" }
    : { pending: "Payment pending", approved: "Payment approved", rejected: "Payment rejected" };
  status.textContent = paymentLabels[order.payment_status] || "Payment status unavailable";
  heading.append(title, status);
  const summary = document.createElement("p");
  summary.className = "admin-order-summary";
  summary.textContent = `${email || order.user_id} · ${new Date(order.created_at).toLocaleString()} · PKR ${Number(order.total_pkr).toLocaleString("en-PK")}`;
  const shipping = document.createElement("p");
  shipping.textContent = `${order.shipping_name} · ${order.shipping_phone} · ${order.shipping_address}`;
  const payment = document.createElement("p");
  const paymentMethod = order.payment_method === "cash_on_delivery" ? "Cash on delivery" : "Online payment";
  payment.textContent = isCashOnDelivery
    ? paymentMethod
    : `${paymentMethod} · Reference: ${order.payment_reference || "Not provided"}`;
  const itemList = document.createElement("ul");
  itemList.className = "admin-order-items";
  items.forEach((item) => {
    const li = document.createElement("li");
    li.textContent = `${item.product_name} × ${item.quantity} — PKR ${Number(item.unit_price_pkr).toLocaleString("en-PK")}`;
    itemList.append(li);
  });
  card.append(heading, summary, shipping, payment);

  if (proofUrl) {
    const proofLink = document.createElement("a");
    proofLink.className = "admin-proof-link";
    proofLink.href = proofUrl;
    proofLink.target = "_blank";
    proofLink.rel = "noopener noreferrer";
    proofLink.textContent = "Open payment screenshot";
    const proofImage = document.createElement("img");
    proofImage.className = "admin-payment-proof-preview";
    proofImage.src = proofUrl;
    proofImage.alt = "Customer payment screenshot";
    proofLink.prepend(proofImage);
    card.append(proofLink);
  } else if (order.payment_method === "manual_online") {
    const missingProof = document.createElement("p");
    missingProof.className = "admin-proof-missing";
    missingProof.textContent = "No payment screenshot is attached.";
    card.append(missingProof);
  }
  card.append(itemList);

  const paymentActions = [];
  if (order.payment_method === "manual_online" && order.payment_status === "pending") {
    paymentActions.push(
      ["Approve payment", "button button-primary", "approve_online_payment", "payment approved", false],
      ["Reject payment", "button button-outline", "reject_online_payment", "payment rejected", false]
    );
  } else if (isCashOnDelivery && order.payment_status === "pending" && order.order_status !== "cancelled") {
    paymentActions.push([
      "Mark COD as paid",
      "button button-primary",
      "mark_cod_payment_received",
      "COD payment marked as collected",
      true
    ]);
  }

  if (paymentActions.length) {
    const actions = document.createElement("div");
    actions.className = "admin-form-actions";
    paymentActions.forEach(([label, className, rpc, successMessage, confirmCollection]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = className;
      button.textContent = label;
      button.addEventListener("click", guardAdminAction(async () => {
        if (confirmCollection && !window.confirm(`Confirm that cash was collected for order ${order.id.slice(0, 8).toUpperCase()}?`)) return;
        button.disabled = true;
        try {
          const { error } = await client.rpc(rpc, { p_order_id: order.id });
          if (error) {
            reportError(adminNotice, error, "Could not update payment status.");
            return;
          }
          await loadOverview();
          showNotice(adminNotice, `Order ${order.id.slice(0, 8).toUpperCase()} ${successMessage}.`);
        } finally {
          button.disabled = false;
        }
      }, "Could not update payment status."));
      actions.append(button);
    });
    card.append(actions);
  }
  return card;
}

async function loadOrders() {
  const { data: orders, error } = await client.from("orders")
    .select("*").order("created_at", { ascending: false }).limit(100);
  if (error) throw error;
  const list = document.querySelector("#admin-orders");
  list.replaceChildren();
  if (!orders.length) {
    const empty = document.createElement("p");
    empty.className = "admin-empty";
    empty.textContent = "No orders yet.";
    list.append(empty);
    document.querySelector("#metric-pending").textContent = "0";
    return;
  }

  const ids = orders.map((order) => order.id);
  const userIds = [...new Set(orders.map((order) => order.user_id))];
  const [{ data: items, error: itemsError }, { data: profiles, error: profilesError }] = await Promise.all([
    client.from("order_items").select("*").in("order_id", ids),
    client.from("profiles").select("id, email").in("id", userIds)
  ]);
  if (itemsError) throw itemsError;
  if (profilesError) throw profilesError;
  const emailById = new Map(profiles.map((profile) => [profile.id, profile.email]));
  const proofUrls = new Map();
  await Promise.all(orders.filter((order) => order.payment_proof_path).map(async (order) => {
    const { data, error: proofError } = await client.storage.from("payment-proofs")
      .createSignedUrl(order.payment_proof_path, 3600);
    if (proofError) throw proofError;
    proofUrls.set(order.id, data.signedUrl);
  }));
  orders.forEach((order) => {
    list.append(renderOrder(
      order,
      items.filter((item) => item.order_id === order.id),
      emailById.get(order.user_id),
      proofUrls.get(order.id)
    ));
  });
  document.querySelector("#metric-pending").textContent = String(orders.filter((order) =>
    order.payment_method === "manual_online" && order.payment_status === "pending"
  ).length);
}

async function loadCustomers() {
  const { data, error } = await client.from("profiles")
    .select("id, email, created_at").order("created_at", { ascending: false }).limit(500);
  if (error) throw error;
  const body = document.querySelector("#admin-customers");
  body.replaceChildren();
  data.forEach((profile) => {
    const row = document.createElement("tr");
    const email = document.createElement("td");
    email.textContent = profile.email;
    const created = document.createElement("td");
    created.textContent = new Date(profile.created_at).toLocaleDateString();
    row.append(email, created);
    body.append(row);
  });
  document.querySelector("#metric-customers").textContent = String(data.length);
}

async function loadOverview() {
  await Promise.all([loadProducts(), loadOrders(), loadCustomers()]);
}

async function loadDashboard() {
  showNotice(adminNotice, "Loading store data…");
  try {
    await Promise.all([loadCategories(), loadContent(), loadPromotions()]);
    await loadOverview();
    showNotice(adminNotice, "");
  } catch (error) {
    reportError(adminNotice, error, "The dashboard could not load. Check that the database setup has been applied.");
  }
}

function bindAdminForms() {
  productForm.addEventListener("submit", guardAdminSubmit(async () => {
    const priceValue = formValue("#product-price");
    const record = {
      name: formValue("#product-name"),
      description: formValue("#product-description"),
      category_slug: formValue("#product-category") || null,
      price_pkr: priceValue === "" ? null : Number(priceValue),
      stock: Number(formValue("#product-stock")),
      image_url: formValue("#product-image"),
      is_active: document.querySelector("#product-active").checked
    };
    const id = formValue("#product-id");
    if (id) record.id = id;
    const { error } = await client.from("products").upsert(record);
    if (error) return reportError(adminNotice, error, "Product could not be saved.");
    resetProductForm();
    await loadProducts();
    showNotice(adminNotice, "Product saved.");
  }, "Product save failed."));

  document.querySelector("#product-cancel").addEventListener("click", resetProductForm);

  categoryForm.addEventListener("submit", guardAdminSubmit(async () => {
    const id = formValue("#category-id");
    const name = formValue("#category-name");
    const record = {
      name,
      slug: slugify(name),
      image_url: formValue("#category-image"),
      is_active: document.querySelector("#category-active").checked
    };
    if (!record.slug) return showNotice(adminNotice, "Enter a category name.", true);
    if (id) record.id = id;
    const { error } = await client.from("categories").upsert(record);
    if (error) return reportError(adminNotice, error, "Category could not be saved.");
    resetCategoryForm();
    await Promise.all([loadCategories(), loadProducts()]);
    showNotice(adminNotice, "Category saved.");
  }, "Category save failed."));
  document.querySelector("#category-cancel").addEventListener("click", resetCategoryForm);

  contentForm.addEventListener("submit", guardAdminSubmit(async () => {
    const records = contentFields.map(([key]) => ({
      key,
      value: document.querySelector(`#content-${key}`).value.trim(),
      is_public: true
    }));
    const { error } = await client.from("site_content").upsert(records, { onConflict: "key" });
    if (error) return reportError(adminNotice, error, "Store content could not be saved.");
    await loadContent();
    showNotice(adminNotice, "Store content saved.");
  }, "Store content save failed."));

  paymentQrFileInput.addEventListener("change", () => {
    if (pendingQrPreviewUrl) URL.revokeObjectURL(pendingQrPreviewUrl);
    pendingQrPreviewUrl = paymentQrFileInput.files[0]
      ? URL.createObjectURL(paymentQrFileInput.files[0])
      : "";
    renderPaymentQrPreview(pendingQrPreviewUrl || savedPaymentQrUrl);
  });

  paymentSettingsForm.addEventListener("submit", guardAdminSubmit(async () => {
    const file = paymentQrFileInput.files[0] || null;
    if (file && !file.type.toLowerCase().startsWith("image/")) {
      showNotice(adminNotice, "Choose an image file supported by your device.", true);
      return;
    }
    if (file && file.size > PAYMENT_QR_MAX_BYTES) {
      showNotice(adminNotice, "The QR image must be 20 MB or smaller.", true);
      return;
    }

    const submitButton = paymentSettingsForm.querySelector('button[type="submit"]');
    let uploadedPath = "";
    submitButton.disabled = true;
    try {
      if (file) {
        const extension = file.name.match(/\.([a-z0-9]{1,10})$/i);
        const fileExtension = extension ? extension[1].toLowerCase() : "image";
        uploadedPath = `qr/${crypto.randomUUID()}.${fileExtension}`;
        const { error: uploadError } = await client.storage
          .from("payment-qr")
          .upload(uploadedPath, file, {
            cacheControl: "3600",
            contentType: file.type,
            upsert: false
          });
        if (uploadError) throw uploadError;
      }

      const records = [
        ["payment_account_name", "#admin-payment-account-name"],
        ["payment_bank_name", "#admin-payment-bank-name"],
        ["payment_account_number", "#admin-payment-account-number"],
        ["payment_instructions", "#admin-payment-instructions"]
      ].map(([key, selector]) => ({
        key,
        value: document.querySelector(selector).value.trim(),
        is_public: true
      }));
      if (uploadedPath) {
        records.push(
          { key: "payment_qr_path", value: uploadedPath, is_public: true },
          { key: "payment_qr_url", value: "", is_public: true }
        );
      }

      const { error } = await client.from("site_content").upsert(records, { onConflict: "key" });
      if (error) {
        if (uploadedPath) {
          const { error: cleanupError } = await client.storage.from("payment-qr").remove([uploadedPath]);
          if (cleanupError) {
            throw new Error(`${error.message}; the new QR upload could not be cleaned up: ${cleanupError.message}`);
          }
        }
        throw error;
      }

      const previousPath = savedPaymentQrPath;
      await loadContent();
      if (pendingQrPreviewUrl) URL.revokeObjectURL(pendingQrPreviewUrl);
      pendingQrPreviewUrl = "";
      paymentQrFileInput.value = "";

      let notice = "Checkout payment details saved.";
      let isWarning = false;
      if (uploadedPath && previousPath && previousPath !== uploadedPath) {
        const { error: cleanupError } = await client.storage.from("payment-qr").remove([previousPath]);
        if (cleanupError) {
          notice = "Payment details saved, but the previous QR image could not be removed.";
          isWarning = true;
        }
      }
      showNotice(adminNotice, notice, isWarning);
    } finally {
      submitButton.disabled = false;
    }
  }, "Payment details could not be saved."));

  promotionForm.addEventListener("submit", guardAdminSubmit(async () => {
    const record = {
      title: formValue("#promotion-title"),
      description: formValue("#promotion-description"),
      image_url: formValue("#promotion-image"),
      is_active: document.querySelector("#promotion-active").checked
    };
    const id = formValue("#promotion-id");
    if (id) record.id = id;
    const { error } = await client.from("promotions").upsert(record);
    if (error) return reportError(adminNotice, error, "Offer could not be saved.");
    resetPromotionForm();
    await loadPromotions();
    showNotice(adminNotice, "Offer saved.");
  }, "Offer save failed."));
  document.querySelector("#promotion-cancel").addEventListener("click", resetPromotionForm);
}

async function syncSession(session) {
  if (!session) {
    if (mfaGate) await mfaGate.ensureVerified(null);
    setAuthenticatedView(null, false);
    return;
  }
  setAuthenticatedView(session, false);
  if (!mfaGate) {
    return showNotice(loginNotice, "Authenticator verification is unavailable. Reload the page and try again.", true);
  }
  const verified = await mfaGate.ensureVerified(session);
  if (!verified) {
    setAuthenticatedView(null, false);
    return showNotice(loginNotice, "Complete authenticator verification to continue.");
  }
  signOutButton.hidden = false;
  const { data, error } = await client.rpc("is_admin");
  if (error) {
    setAuthenticatedView(session, false);
    return showNotice(loginNotice, `Could not verify administrator access. ${error.message}`, true);
  }
  if (!data) {
    setAuthenticatedView(session, false);
    return showNotice(loginNotice, "This account does not have administrator access. Ask the project owner to grant the role in Supabase.", true);
  }
  setAuthenticatedView(session, true);
  await loadDashboard();
}

if (!client) {
  showNotice(loginNotice, window.ajSupabaseError || "Supabase is unavailable. Check the client setup and try again.", true);
  document.querySelector("#admin-login-form").querySelectorAll("input, button").forEach((field) => {
    field.disabled = true;
  });
} else {
  if (mfaGate) mfaGate.setOnVerified(syncSession);
  document.querySelector("#admin-login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    showNotice(loginNotice, "Signing in…");
    const email = formValue("#admin-email");
    const password = document.querySelector("#admin-password").value;
    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) return reportError(loginNotice, error, "Sign in failed.");
      if (!data.session) return showNotice(loginNotice, "Confirm your email before signing in.", true);
      await syncSession(data.session);
    } catch (error) {
      reportError(loginNotice, error, "Sign in failed.");
    }
  });

  signOutButton.addEventListener("click", async () => {
    const { error } = await client.auth.signOut();
    if (error) return reportError(adminNotice, error, "Sign out failed.");
    setAuthenticatedView(null, false);
    showNotice(loginNotice, "You have signed out.");
  });

  document.querySelectorAll("[data-admin-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.adminTab;
      document.querySelectorAll("[data-admin-tab]").forEach((item) => {
        const selected = item === tab;
        item.classList.toggle("is-active", selected);
        item.setAttribute("aria-selected", String(selected));
      });
      document.querySelectorAll("[data-admin-panel]").forEach((panel) => {
        const selected = panel.dataset.adminPanel === target;
        panel.hidden = !selected;
        panel.classList.toggle("is-active", selected);
      });
    });
  });

  bindAdminForms();
  client.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => {
      syncSession(session).catch((error) => reportError(adminNotice, error, "Could not verify administrator session."));
    }, 0);
  });
  client.auth.getSession().then(({ data, error }) => {
    if (error) return reportError(loginNotice, error, "Could not restore sign-in session.");
    return syncSession(data.session);
  }).catch((error) => reportError(loginNotice, error, "Could not restore sign-in session."));
}
