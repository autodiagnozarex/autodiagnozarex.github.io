(function () {
  const cfg = window.REX_SUPABASE_CONFIG || {};
  const configured = cfg.url && cfg.anonKey &&
    !cfg.url.includes("PASTE_") && !cfg.anonKey.includes("PASTE_");

  let db = null;
  if (configured && window.supabase) {
    db = window.supabase.createClient(cfg.url, cfg.anonKey);
  }

  const modal = document.getElementById("rexOrderModal");
  const closeBtn = document.getElementById("rexOrderClose");
  const form = document.getElementById("rexOrderForm");
  const feedback = document.getElementById("rexOrderFeedback");
  const submitBtn = document.getElementById("rexOrderSubmit");
  let selectedProduct = null;

  function showFeedback(message, type) {
    feedback.textContent = message;
    feedback.className = "rex-order-feedback " + type;
  }

  function openOrder(product, price) {
    selectedProduct = { name: product, price: price };
    document.getElementById("rexOrderProductName").textContent = product;
    document.getElementById("rexOrderProductPrice").textContent = price;
    feedback.className = "rex-order-feedback";
    feedback.textContent = "";
    form.reset();
    document.getElementById("rexOrderQuantity").value = "1";
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    document.getElementById("rexCustomerName").focus();
  }

  function closeOrder() {
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  document.querySelectorAll(".order-btn").forEach(function (button) {
    button.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      openOrder(this.dataset.product, this.dataset.price);
    });
  });

  const detailOrder = document.getElementById("detailOrder");
  if (detailOrder) {
    detailOrder.addEventListener("click", function () {
      const title = document.getElementById("detailTitle").textContent.trim();
      const price = document.getElementById("detailPrice").textContent.trim();
      if (title && price) openOrder(title, price);
    });
  }

  closeBtn.addEventListener("click", closeOrder);
  modal.addEventListener("click", function (event) {
    if (event.target === modal) closeOrder();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && modal.classList.contains("open")) closeOrder();
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!selectedProduct) return;

    if (!db) {
      showFeedback("Sistemi i porosive ende nuk është konfiguruar. Kontakto administratorin.", "error");
      return;
    }

    const quantity = Math.max(1, Math.min(10, Number(document.getElementById("rexOrderQuantity").value || 1)));
    const priceNumber = Number(String(selectedProduct.price).replace(/[^\d.,]/g, "").replace(",", "."));
    const order = {
      customer_name: document.getElementById("rexCustomerName").value.trim(),
      phone: document.getElementById("rexCustomerPhone").value.trim(),
      city: document.getElementById("rexCustomerCity").value.trim(),
      address: document.getElementById("rexCustomerAddress").value.trim(),
      product_name: selectedProduct.name,
      product_price: Number.isFinite(priceNumber) ? priceNumber : null,
      quantity: quantity,
      total_price: Number.isFinite(priceNumber) ? priceNumber * quantity : null,
      note: document.getElementById("rexCustomerNote").value.trim() || null,
      payment_method: "cash_on_delivery",
      status: "new"
    };

    if (!order.customer_name || !order.phone || !order.city || !order.address) {
      showFeedback("Plotëso të gjitha fushat e detyrueshme.", "error");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "DUKE DËRGUAR...";
    try {
      const { error } = await db.from("orders").insert(order);
if (error) throw error;
      if (error) throw error;
      form.reset();
      showFeedback("Porosia u regjistrua me sukses! Do të kontaktohesh për konfirmim.", "success");
    } catch (err) {
      console.error("Order submit failed:", err);
      showFeedback("Porosia nuk u dërgua. Provo përsëri pas pak.", "error");
      submitBtn.textContent = "KONFIRMO POROSINË";
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Formulari i kontrollit të përputhshmërisë ruhet si kërkesë në panel.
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
        const { error } = await db.from("compatibility_requests").insert(request);
        if (error) throw error;
        compatibilityForm.reset();
        alert("Kërkesa u dërgua me sukses. Faleminderit!");
      } catch (err) {
        console.error("Compatibility request failed:", err);
        alert("Kërkesa nuk u dërgua. Provo përsëri.");
      }
    });
  }
})();