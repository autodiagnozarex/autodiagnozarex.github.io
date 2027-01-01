(function () {
  "use strict";

  // ==========================================
  // REX SUPABASE CONFIGURATION
  // ==========================================

  const cfg = window.REX_SUPABASE_CONFIG || {};
  const configured =
    cfg.url &&
    cfg.anonKey &&
    !cfg.url.includes("PASTE_") &&
    !cfg.anonKey.includes("PASTE_");

  let db = null;

  if (configured && window.supabase) {
    db = window.supabase.createClient(cfg.url, cfg.anonKey);
  }

  // ==========================================
  // ORDER FORM ELEMENTS
  // ==========================================

  const modal = document.getElementById("rexOrderModal");
  const closeBtn = document.getElementById("rexOrderClose");
  const form = document.getElementById("rexOrderForm");
  const feedback = document.getElementById("rexOrderFeedback");
  const submitBtn = document.getElementById("rexOrderSubmit");

  let selectedProduct = null;
  let stockMap = {};
  let quantityMap = {};
  let priceMap = {};
  let stockReady = false;

  // ==========================================
  // PRODUCT DATABASE IDs
  // ==========================================

  let products = [
    { id: "delphi-ds150e", names: ["Delphi DS150E"] },
    { id: "bmw-enet", names: ["BMW ENET"] },
    { id: "vag-kkl", names: ["VAG-KKL", "Kabllo VAG-KKL"] },
    { id: "vcds-hex-v2", names: ["HEX-V2", "VCDS HEX-V2"] }
  ];

  // ==========================================
  // HELPER FUNCTIONS
  // ==========================================

  function normalize(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  }

  function findProductId(name) {
    const value = normalize(name);

    for (const product of products) {
      if (product.names.some(item => normalize(item) === value)) {
        return product.id;
      }
    }

    return null;
  }

  function getProductIdsFromOrder(name) {
    const value = normalize(name);

    return products
      .filter(product =>
        product.names.some(item => value.includes(normalize(item)))
      )
      .map(product => product.id);
  }

  // Register products loaded dynamically from the public products table.
  window.__rexRegisterProducts = function (rows) {
    (rows || []).forEach(row => {
      if (!row || !row.id || !row.name) return;
      const id = String(row.id);
      const name = String(row.name);
      const existing = products.find(item => item.id === id);
      if (existing) {
        if (!existing.names.includes(name)) existing.names.unshift(name);
      } else {
        products.push({ id, names: [name] });
      }
    });
  };

  function isInStock(productName) {
    const id = findProductId(productName);
    return !!id && stockMap[id] === true && Number(quantityMap[id] || 0) > 0;
  }

  function availableQuantity(productName) {
    const id = findProductId(productName);
    return id ? Math.max(0, Number(quantityMap[id] || 0)) : 0;
  }
  window.__rexAvailableQuantity = availableQuantity;

  function getOrderItems() {
    return Array.isArray(selectedProduct?.items) ? selectedProduct.items : [];
  }

  function quantityError(items) {
    for (const item of items || []) {
      const available = availableQuantity(item.name);
      const requested = Math.max(1, Number(item.quantity || 1));
      if (requested > available) {
        return `Nuk ka mjaftueshëm produkte në stok! Mund të porosisni maksimum ${available} copë për ${item.name}.`;
      }
      if (available < 1) return `${item.name} aktualisht nuk është në stok.`;
    }
    return null;
  }

  function showFeedback(message, type) {
    if (!feedback) return;

    feedback.textContent = message;
    feedback.className = "rex-order-feedback " + type;
  }

  // ==========================================
  // OUT OF STOCK POPUP
  // ==========================================

  function createStockNotice() {
    if (document.getElementById("rexStockNotice")) return;

    const style = document.createElement("style");
    style.id = "rexStockNoticeStyle";

    style.textContent = `
      #rexStockNotice {
        position: fixed;
        inset: 0;
        z-index: 999999;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        background: rgba(0,0,0,.80);
        backdrop-filter: blur(7px);
        -webkit-backdrop-filter: blur(7px);
        opacity: 0;
        visibility: hidden;
        transition: opacity .25s ease, visibility .25s ease;
      }

      #rexStockNotice.open {
        opacity: 1;
        visibility: visible;
      }

      #rexStockNotice .rex-stock-box {
        width: 100%;
        max-width: 410px;
        background: #151515;
        border: 1px solid rgba(239,68,68,.55);
        border-radius: 18px;
        padding: 32px 24px;
        text-align: center;
        box-shadow: 0 20px 70px rgba(0,0,0,.55);
        transform: translateY(15px) scale(.97);
        transition: transform .25s ease;
      }

      #rexStockNotice.open .rex-stock-box {
        transform: translateY(0) scale(1);
      }

      #rexStockNotice .rex-stock-icon {
        width: 62px;
        height: 62px;
        margin: 0 auto 20px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 50%;
        background: rgba(239,68,68,.12);
        color: #ef4444;
        font-size: 34px;
        font-weight: 800;
      }

      #rexStockNotice h2 {
        color: #fff;
        font-size: 21px;
        font-weight: 800;
        margin: 0 0 12px;
        letter-spacing: .3px;
      }

      #rexStockNotice p {
        color: #aaa;
        font-size: 14px;
        line-height: 1.7;
        margin: 0 0 25px;
      }

      #rexStockNotice .rex-stock-back {
        width: 100%;
        border: none;
        border-radius: 9px;
        padding: 15px 20px;
        background: #c62828;
        color: #fff;
        font-size: 14px;
        font-weight: 800;
        letter-spacing: .4px;
        cursor: pointer;
        transition: background .2s ease, transform .2s ease;
      }

      #rexStockNotice .rex-stock-back:hover {
        background: #e03131;
        transform: translateY(-1px);
      }

      body.rex-stock-open {
        overflow: hidden !important;
      }
    `;

    document.head.appendChild(style);

    const notice = document.createElement("div");
    notice.id = "rexStockNotice";
    notice.setAttribute("aria-hidden", "true");

    notice.innerHTML = `
      <div class="rex-stock-box"
           role="dialog"
           aria-modal="true"
           aria-labelledby="rexStockTitle">

        <div class="rex-stock-icon">!</div>

        <h2 id="rexStockTitle">
          PRODUKTI NUK ËSHTË NË STOK
        </h2>

        <p>
          Na vjen keq, ky produkt aktualisht nuk është
          në dispozicion. Ju lutemi kontrolloni produktet e tjera.
        </p>

        <button type="button" class="rex-stock-back">
          KTHEHU TE PRODUKTET
        </button>

      </div>
    `;

    document.body.appendChild(notice);

    notice.querySelector(".rex-stock-back")
      .addEventListener("click", closeStockNotice);

    notice.addEventListener("click", function (event) {
      if (event.target === notice) closeStockNotice();
    });
  }

  function showStockNotice() {
    createStockNotice();

    const notice = document.getElementById("rexStockNotice");
    const isEnglish = document.documentElement.lang === "en";
    const title = notice.querySelector("#rexStockTitle");
    const message = notice.querySelector("p");
    const backButton = notice.querySelector(".rex-stock-back");

    if (title) title.textContent = isEnglish
      ? "PRODUCT IS OUT OF STOCK"
      : "PRODUKTI NUK ËSHTË NË STOK";
    if (message) message.textContent = isEnglish
      ? "Sorry, this product is currently unavailable. Please check our other products."
      : "Na vjen keq, ky produkt aktualisht nuk është në dispozicion. Ju lutemi kontrolloni produktet e tjera.";
    if (backButton) backButton.textContent = isEnglish
      ? "BACK TO PRODUCTS"
      : "KTHEHU TE PRODUKTET";

    notice.classList.add("open");
    notice.setAttribute("aria-hidden", "false");
    document.body.classList.add("rex-stock-open");
  }

  function closeStockNotice() {
    const notice = document.getElementById("rexStockNotice");
    if (!notice) return;

    notice.classList.remove("open");
    notice.setAttribute("aria-hidden", "true");
    document.body.classList.remove("rex-stock-open");

    setTimeout(function () {
      const productsSection =
        document.querySelector("#products") ||
        document.querySelector("#produktet") ||
        document.querySelector(".products-section") ||
        document.querySelector(".products-grid") ||
        document.querySelector(".product-grid") ||
        document.querySelector(".product-list");

      if (productsSection) {
        productsSection.scrollIntoView({
          behavior: "smooth",
          block: "start"
        });
      }
    }, 150);
  }

  createStockNotice();

  const defaultPrices = {
    "delphi-ds150e": 65,
    "bmw-enet": 40,
    "vag-kkl": 20,
    "vcds-hex-v2": 45
  };

  function money(value) {
    return Number(value).toFixed(2).replace(/\.00$/, "") + "€";
  }

  function getProductPrice(productId) {
    const item = priceMap[productId] || {};
    const regular = Number(item.regular_price);
    const fallback = defaultPrices[productId] || 0;
    const normalPrice = Number.isFinite(regular) && regular > 0 ? regular : fallback;
    const sale = item.sale_price == null || item.sale_price === "" ? null : Number(item.sale_price);
    const hasSale = sale !== null && Number.isFinite(sale) && sale > 0 && sale < normalPrice;
    return { regular: normalPrice, sale: hasSale ? sale : null, current: hasSale ? sale : normalPrice };
  }

  function priceMarkup(productId, includeUnit = true) {
    const prices = getProductPrice(productId);
    const unit = includeUnit ? ` <small>${document.documentElement.lang === "en" ? "/ unit" : "/ copë"}</small>` : "";
    if (prices.sale !== null) {
      return `<span class="rex-old-price">${money(prices.regular)}</span> <strong class="rex-sale-price">${money(prices.sale)}</strong>${unit}`;
    }
    return `<strong class="rex-regular-price">${money(prices.regular)}</strong>${unit}`;
  }

  function applyProductPrices() {
    document.querySelectorAll(".product-card").forEach(card => {
      const button = card.querySelector(".order-btn");
      if (!button) return;
      const productId = findProductId(button.dataset.product);
      if (!productId) return;
      const prices = getProductPrice(productId);
      button.dataset.price = money(prices.current);
      const cartButton = card.querySelector(".add-cart-btn");
      if (cartButton) cartButton.dataset.price = money(prices.current);
      const priceElement = card.querySelector(".price");
      if (priceElement) priceElement.innerHTML = priceMarkup(productId, true);
    });

    const detailTitle = document.getElementById("detailTitle");
    const detailPrice = document.getElementById("detailPrice");
    if (detailTitle && detailPrice) {
      const productId = findProductId(detailTitle.textContent.trim());
      if (productId) {
        const prices = getProductPrice(productId);
        detailPrice.innerHTML = priceMarkup(productId, false);
        const detailBuy = document.getElementById("detailOrder");
        if (detailBuy) detailBuy.dataset.price = money(prices.current);
      }
    }

    window.dispatchEvent(new CustomEvent("rex:prices-updated"));
  }

  window.__rexPriceMarkup = function (productName, includeUnit = false) {
    const id = findProductId(productName);
    return id ? priceMarkup(id, includeUnit) : "";
  };
  window.__rexCurrentPrice = function (productName) {
    const id = findProductId(productName);
    return id ? money(getProductPrice(id).current) : null;
  };

  // ==========================================
  // PRODUCT CARD STOCK STATUS
  // ==========================================

  function updateProductCard(card, inStock) {
    card.dataset.stock = inStock ? "in" : "out";

    const status = card.querySelector(".stock-status");
    const orderButton = card.querySelector(".order-btn");
    const cartButton = card.querySelector(".add-cart-btn");

    if (status) {
      status.textContent = inStock ? "IN STOCK" : "OUT OF STOCK";
      status.classList.toggle("out-of-stock", !inStock);
    }

    [orderButton, cartButton].forEach(button => {
      if (!button) return;

      button.disabled = false;
      button.classList.toggle("out-of-stock", !inStock);

      button.setAttribute(
        "aria-label",
        inStock ? "Porosit produktin" : "Produkti nuk është në stok"
      );
    });
  }

  // ==========================================
  // PRODUCT DETAIL STOCK STATUS
  // ==========================================

  function updateDetailStatus() {
    const title = document.getElementById("detailTitle");
    const status = document.getElementById("detailStockStatus");
    const orderButton = document.getElementById("detailOrder");
    const cartButton = document.getElementById("detailAddCart");

    if (!title || !status || !orderButton) return;

    const productName = title.textContent.trim();
    const inStock = isInStock(productName);

    status.textContent = inStock ? "IN STOCK" : "OUT OF STOCK";
    status.classList.toggle("out-of-stock", !inStock);

    orderButton.disabled = false;
    orderButton.textContent = "BUY NOW";
    orderButton.classList.toggle("out-of-stock", !inStock);

    if (cartButton) {
      cartButton.disabled = false;
      cartButton.classList.toggle("out-of-stock", !inStock);
    }
  }

  // ==========================================
  // LOAD STOCK FROM SUPABASE
  // ==========================================

  async function loadStock() {
    const cards = Array.from(
      document.querySelectorAll(".product-card")
    );

    stockReady = false;

    cards.forEach(card => updateProductCard(card, false));

    const detailOrder = document.getElementById("detailOrder");
    const detailCart = document.getElementById("detailAddCart");

    if (detailOrder) detailOrder.disabled = false;
    if (detailCart) detailCart.disabled = false;

    if (!db) {
      stockMap = {};
      quantityMap = {};
      console.error("REX: Supabase nuk është konfiguruar.");
      updateDetailStatus();
      return;
    }

    try {
      let { data, error } = await db
        .from("product_stock")
        .select("product_id, in_stock, quantity, regular_price, sale_price");

      // Backward-compatible fallback: stock remains functional before the price SQL is applied.
      if (error) {
        const fallback = await db
          .from("product_stock")
          .select("product_id, in_stock, quantity");
        if (fallback.error) throw fallback.error;
        data = fallback.data || [];
      }

      const newStockMap = {};
      const newQuantityMap = {};
      const newPriceMap = {};

      (data || []).forEach(row => {
        const quantity = Number(row.quantity ?? (row.in_stock ? 1 : 0));
        newQuantityMap[row.product_id] = Math.max(0, quantity);
        newStockMap[row.product_id] = row.in_stock === true && quantity > 0;
        newPriceMap[row.product_id] = {
          regular_price: row.regular_price,
          sale_price: row.sale_price
        };
      });

      products.forEach(product => {
        if (typeof newStockMap[product.id] !== "boolean") {
          newStockMap[product.id] = false;
        }
      });

      stockMap = newStockMap;
      quantityMap = newQuantityMap;
      priceMap = newPriceMap;
      stockReady = true;
      applyProductPrices();

      cards.forEach(card => {
        const button = card.querySelector(".order-btn");

        const productId = button
          ? findProductId(button.dataset.product)
          : null;

        updateProductCard(
          card,
          productId ? stockMap[productId] === true : false
        );
      });

      updateDetailStatus();
      if (typeof window.__rexRefreshStockLanguage === "function") {
        window.__rexRefreshStockLanguage();
      }

      console.log("REX: Stoku u ngarkua me sukses.", stockMap);

    } catch (error) {
      stockReady = false;
      stockMap = {};
      quantityMap = {};
      priceMap = {};

      console.error("REX: Gabim gjatë ngarkimit të stokut:", error);

      cards.forEach(card => updateProductCard(card, false));
      updateDetailStatus();
      if (typeof window.__rexRefreshStockLanguage === "function") {
        window.__rexRefreshStockLanguage();
      }
    }
  }

  window.__rexReloadStock = loadStock;

  // ==========================================
  // ORDER FORM
  // ==========================================

  function openOrder(product, price) {
    if (!stockReady || !isInStock(product)) {
      showStockNotice();
      return;
    }

    if (!modal || !form) return;

    const livePrice = window.__rexCurrentPrice(product) || price;
    selectedProduct = {
      name: product,
      price: livePrice,
      items: [{ name: product, product_id: findProductId(product), quantity: 1 }]
    };

    const productName = document.getElementById("rexOrderProductName");
    const productPrice = document.getElementById("rexOrderProductPrice");
    const quantity = document.getElementById("rexOrderQuantity");
    const customerName = document.getElementById("rexCustomerName");

    if (productName) productName.textContent = product;
    if (productPrice) productPrice.textContent = livePrice;

    if (feedback) {
      feedback.className = "rex-order-feedback";
      feedback.textContent = "";
    }

    form.reset();

    if (quantity) {
      quantity.value = "1";
      quantity.min = "1";
      quantity.max = String(availableQuantity(product));
      quantity.readOnly = false;
    }

    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");

    document.body.style.overflow = "hidden";

    if (customerName) customerName.focus();
  }

  // Open one order form for the entire cart, validating every item separately.
  function openCartOrder(items, total) {
    if (!Array.isArray(items) || !items.length || !stockReady) {
      showStockNotice();
      return false;
    }

    const unavailableItems = items.filter(item => !isInStock(item && item.name));
    if (unavailableItems.length) {
      showStockNotice();
      return false;
    }
    const limitError = quantityError(items);
    if (limitError) {
      window.__rexLastStockError = limitError;
      return false;
    }

    if (!modal || !form) return false;

    const details = items
      .map(item => `${item.name} x${Math.max(1, Number(item.quantity || 1))}`)
      .join("; ");
    const cartLabel = document.documentElement.lang === "en" ? "Cart: " : "Shporta: ";
    const price = `${Number(total || 0)}€`;

    selectedProduct = {
      name: cartLabel + details,
      price,
      items: items.map(item => ({ name: item.name, product_id: findProductId(item.name), quantity: Math.max(1, Number(item.quantity || 1)) }))
    };

    const cartLimitError = quantityError(selectedProduct.items);
    if (cartLimitError) {
      window.__rexLastStockError = cartLimitError;
      return false;
    }
    window.__rexLastStockError = "";

    form.reset();

    const productName = document.getElementById("rexOrderProductName");
    const productPrice = document.getElementById("rexOrderProductPrice");
    const quantity = document.getElementById("rexOrderQuantity");
    const customerName = document.getElementById("rexCustomerName");

    if (productName) productName.textContent = selectedProduct.name;
    if (productPrice) productPrice.textContent = price;
    if (quantity) {
      quantity.value = "1";
      quantity.readOnly = true;
    }
    if (feedback) {
      feedback.className = "rex-order-feedback";
      feedback.textContent = "";
    }

    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    if (customerName) customerName.focus();

    return true;
  }

  window.__rexOpenCartOrder = openCartOrder;

  function closeOrder() {
    if (!modal) return;

    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  // ==========================================
  // CENTRAL STOCK CHECK FOR ALL BUTTONS
  // ==========================================

  function getClickedProduct(button) {
    if (
      button.id === "detailOrder" ||
      button.id === "detailAddCart"
    ) {
      const title = document.getElementById("detailTitle");
      return title ? title.textContent.trim() : "";
    }

    const card = button.closest(".product-card");

    if (card) {
      const orderButton = card.querySelector(".order-btn");

      if (orderButton) {
        return orderButton.dataset.product || "";
      }
    }

    return button.dataset.product || "";
  }

  document.addEventListener("click", function (event) {
    const target = event.target;

    if (!target || typeof target.closest !== "function") return;

    const button = target.closest(
      ".order-btn, .add-cart-btn, #detailOrder, #detailAddCart"
    );

    if (!button || button.id === "rexCartCheckoutTrigger") return;

    const productName = getClickedProduct(button);

    if (!stockReady || !isInStock(productName)) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      showStockNotice();
    }
  }, true);

  // ==========================================
  // RESTORE BUY NOW ORDER FORM
  // ==========================================

  document.querySelectorAll(".order-btn").forEach(function (button) {
    button.addEventListener("click", function (event) {
      if (this.id === "rexCartCheckoutTrigger") return;
      event.preventDefault();

      if (!stockReady || !isInStock(this.dataset.product)) {
        showStockNotice();
        return;
      }

      openOrder(
        this.dataset.product,
        this.dataset.price
      );
    });
  });

  // Dynamically added product cards are handled here (static cards keep their original listeners).
  document.addEventListener("click", function (event) {
    const button = event.target && event.target.closest
      ? event.target.closest(".product-card[data-rex-dynamic='true'] .order-btn")
      : null;
    if (!button) return;
    event.preventDefault();
    openOrder(button.dataset.product, button.dataset.price);
  });

  const detailOrderButton = document.getElementById("detailOrder");

  if (detailOrderButton) {
    detailOrderButton.addEventListener("click", function (event) {
      event.preventDefault();

      const title = document.getElementById("detailTitle");
      const price = document.getElementById("detailPrice");

      if (!title || !price) return;

      const productName = title.textContent.trim();

      if (!stockReady || !isInStock(productName)) {
        showStockNotice();
        return;
      }

      openOrder(
        productName,
        price.textContent.trim()
      );
    });
  }

  // ==========================================
  // ORDER MODAL CLOSE EVENTS
  // ==========================================

  if (closeBtn) {
    closeBtn.addEventListener("click", closeOrder);
  }

  if (modal) {
    modal.addEventListener("click", function (event) {
      if (event.target === modal) closeOrder();
    });
  }

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;

    if (modal && modal.classList.contains("open")) {
      closeOrder();
    }

    const notice = document.getElementById("rexStockNotice");

    if (notice && notice.classList.contains("open")) {
      closeStockNotice();
    }
  });

  // ==========================================
  // VALIDATE ORDER STOCK
  // ==========================================

  function validateOrderStock() {
    if (!stockReady) return "Stoku nuk mund të kontrollohet. Ju lutem provoni përsëri.";
    if (!selectedProduct) return "Produkti nuk është zgjedhur.";
    const quantityInput = document.getElementById("rexOrderQuantity");
    const items = getOrderItems().map(item => ({ ...item }));
    if (!items.length) return "Produktet nuk mund të verifikohen. Ju lutem kontaktoni administratorin.";
    if (items.length === 1 && !quantityInput?.readOnly) {
      items[0].quantity = Math.max(1, Number(quantityInput?.value || 1));
    }
    for (const item of items) {
      const id = item.product_id || findProductId(item.name);
      if (!id) return "Produkti nuk mund të verifikohet. Ju lutem kontaktoni administratorin.";
      const available = Math.max(0, Number(quantityMap[id] || 0));
      if (Number(item.quantity) > available) {
        return `Nuk ka mjaftueshëm produkte në stok! Mund të porosisni maksimum ${available} copë për ${item.name}.`;
      }
      if (available < 1) return `${item.name} aktualisht nuk është në stok.`;
    }
    return null;
  }

  // Show the exact available limit while the customer is entering quantity.
  const orderQuantityInput = document.getElementById("rexOrderQuantity");
  if (orderQuantityInput) {
    orderQuantityInput.addEventListener("input", () => {
      if (!selectedProduct || orderQuantityInput.readOnly) return;
      const items = getOrderItems();
      if (items.length !== 1) return;
      const available = availableQuantity(items[0].name);
      const requested = Math.max(0, Number(orderQuantityInput.value || 0));
      if (requested > available) {
        showFeedback(`Nuk ka mjaftueshëm produkte në stok! Mund të porosisni maksimum ${available} copë.`, "error");
      } else {
        showFeedback("", "");
      }
    });
  }

  // ==========================================
  // SUBMIT ORDER
  // ==========================================

  if (form) {
    form.addEventListener("submit", async function (event) {
      event.preventDefault();

      if (!selectedProduct) return;

      if (!db) {
        showFeedback(
          "Sistemi i porosive ende nuk është konfiguruar. Kontakto administratorin.",
          "error"
        );
        return;
      }

      const stockError = validateOrderStock();

      if (stockError) {
        showFeedback(stockError, "error");
        return;
      }

      const quantityInput = document.getElementById("rexOrderQuantity");

      const orderItems = getOrderItems().map(item => ({
        product_id: item.product_id || findProductId(item.name),
        name: item.name,
        quantity: Math.max(1, Number(item.quantity || 1))
      }));
      if (orderItems.length === 1 && !quantityInput?.readOnly) {
        orderItems[0].quantity = Math.max(1, Number(quantityInput?.value || 1));
      }
      const quantity = quantityInput?.readOnly ? 1 : Math.max(1, Number(quantityInput?.value || 1));

      const priceNumber = Number(
        String(selectedProduct.price)
          .replace(/[^\d.,]/g, "")
          .replace(",", ".")
      );

      const order = {
        customer_name: document.getElementById("rexCustomerName").value.trim(),
        phone: document.getElementById("rexCustomerPhone").value.trim(),
        city: document.getElementById("rexCustomerCity").value.trim(),
        address: document.getElementById("rexCustomerAddress").value.trim(),
        product_name: selectedProduct.name,

        product_price: Number.isFinite(priceNumber)
          ? priceNumber
          : null,

        quantity: quantity,

        total_price: Number.isFinite(priceNumber)
          ? priceNumber * quantity
          : null,

        note: document.getElementById("rexCustomerNote").value.trim() || null,

        payment_method: "cash_on_delivery",
        status: "new"
      };

      if (
        !order.customer_name ||
        !order.phone ||
        !order.city ||
        !order.address
      ) {
        showFeedback(
          "Plotëso të gjitha fushat e detyrueshme.",
          "error"
        );
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "DUKE DËRGUAR...";
      }

      try {
        // The database function validates and decrements all items atomically.
        const latestStockError = validateOrderStock();
        if (latestStockError) throw new Error(latestStockError);

        const { data: savedOrder, error } = await db.rpc("rex_create_order_with_stock", {
          p_order: order,
          p_items: orderItems.map(item => ({ product_id: item.product_id, quantity: item.quantity }))
        });
        if (error) throw error;
        if (!savedOrder) throw new Error("Porosia nuk u konfirmua nga databaza.");
        await loadStock();

        form.reset();

        showFeedback(
          "Porosia u regjistrua me sukses! Do të kontaktohesh për konfirmim.",
          "success"
        );

      } catch (error) {
        console.error("Order submit failed:", error);

        showFeedback(
          error.message && (error.message.toLowerCase().includes("stok") || error.message.toLowerCase().includes("sasi"))
            ? error.message
            : "Porosia nuk u dërgua. Provo përsëri pas pak.",
          "error"
        );

      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = "KONFIRMO POROSINË";
        }
      }
    });
  }

  // ==========================================
  // COMPATIBILITY FORM
  // ==========================================

  const compatibilityForm = document.getElementById("compatibilityForm");

  if (compatibilityForm) {
    compatibilityForm.addEventListener("submit", async function (event) {
      event.preventDefault();

      if (!db) {
        alert("Sistemi ende nuk është konfiguruar.");
        return;
      }

      const request = {
        car_brand: document.getElementById("carBrand").value,
        car_model: document.getElementById("carModel").value.trim(),
        car_year: document.getElementById("carYear").value,
        need: document.getElementById("carNeed").value || null
      };

      try {
        const { error } = await db
          .from("compatibility_requests")
          .insert(request);

        if (error) throw error;

        compatibilityForm.reset();

        alert("Kërkesa u dërgua me sukses. Faleminderit!");

      } catch (error) {
        console.error("Compatibility request failed:", error);
        alert("Kërkesa nuk u dërgua. Provo përsëri.");
      }
    });
  }

  // ==========================================
  // LIVE STOCK UPDATES FROM ADMIN
  // ==========================================

  function listenForStockChanges() {
    if (!db) return;

    db.channel("rex-public-stock")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "product_stock"
        },
        function () {
          loadStock();
        }
      )
      .subscribe();
  }

  // ==========================================
  // INITIALIZE
  // ==========================================

  loadStock();
  listenForStockChanges();

})();
