(function () {
  "use strict";

  const cfg = window.REX_SUPABASE_CONFIG || {};
  const configured = cfg.url && cfg.anonKey &&
    !cfg.url.includes("PASTE_") &&
    !cfg.anonKey.includes("PASTE_");

  const loginCard = document.getElementById("loginCard");
  const dashboard = document.getElementById("dashboard");
  const loginError = document.getElementById("loginError");

  if (!configured || !window.supabase) {
    loginError.textContent = "Konfiguro fillimisht supabase-config.js.";
    return;
  }

  const db = window.supabase.createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  });

  let allOrders = [];
  let allProducts = [];
  let busy = false;
  let realtimeChannel = null;
  let serviceWorkerRegistration = null;

  const READ_NOTIFICATIONS_KEY = "rex_admin_read_notifications";

  // REX ADMIN PUSH - VAPID PUBLIC KEY
  const VAPID_PUBLIC_KEY =
    "BLFgqF57hkkvaXvpWyDYxC0eAfYXQpPAiItITKS_9OFHXczWxDzOCfVEBx9EU3RbTETsO3vQEAKXkx-_cf6lmB0";

  const statuses = [
    "new",
    "confirmed",
    "shipped",
    "delivered",
    "cancelled"
  ];

  const productNames = {
    "delphi-ds150e": "Delphi DS150E",
    "bmw-enet": "BMW ENET",
    "vag-kkl": "VAG-KKL",
    "vcds-hex-v2": "VCDS HEX-V2"
  };

  const pageInfo = {
    dashboardPage: {
      title: "Dashboard",
      description: "Përmbledhja e aktivitetit të dyqanit."
    },
    ordersPage: {
      title: "Porositë",
      description: "Shikoni dhe menaxhoni porositë e klientëve."
    },
    notificationsPage: {
      title: "Notifikacionet",
      description: "Njoftimet për porositë e klientëve."
    },
    stockPage: {
      title: "Produktet dhe stoku",
      description: "Menaxhoni disponueshmërinë e produkteve."
    }
  };

  // ==========================================
  // HELPERS
  // ==========================================

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[ch]));
  }

  function statusLabel(status) {
    return {
      new: "E re",
      confirmed: "E konfirmuar",
      shipped: "Në transport",
      delivered: "E dorëzuar",
      cancelled: "E anuluar"
    }[status] || status;
  }

  function statusColor(status) {
    return {
      new: "#e0a52a",
      confirmed: "#4199ed",
      shipped: "#a879ed",
      delivered: "#38bd70",
      cancelled: "#e05252"
    }[status] || "#999";
  }

  function formatDate(value) {
    if (!value) return "—";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";

    const day = String(date.getDate()).padStart(2, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const year = date.getFullYear();
    const hours = String(date.getHours()).padStart(2, "0");
    const minutes = String(date.getMinutes()).padStart(2, "0");

    return `${day}.${month}.${year} · ${hours}:${minutes}`;
  }

  function serialNumber(order) {
    if (/^\d+$/.test(String(order.id))) {
      return String(order.id).padStart(4, "0");
    }
    return String(order.id);
  }

  function showMessage(message, isError = false) {
    let box = document.getElementById("adminMessage");

    if (!box) {
      box = document.createElement("div");
      box.id = "adminMessage";
      box.style.cssText =
        "padding:12px;margin-bottom:15px;border-radius:9px;font-weight:600;";

      const main = document.querySelector(".main");

      if (!main) return;
      main.prepend(box);
    }

    box.style.background = isError ? "#381719" : "#153321";
    box.style.color = isError ? "#ff9999" : "#91e6ae";
    box.textContent = message;

    clearTimeout(box._timer);
    box._timer = setTimeout(() => box.remove(), 4500);
  }

  // ==========================================
  // PWA SERVICE WORKER
  // ==========================================

  async function registerServiceWorker() {
    const status = document.getElementById("notificationPermission");

    if (!("serviceWorker" in navigator)) {
      if (status) {
        status.textContent = "Service Worker nuk mbështetet në këtë browser.";
      }
      return null;
    }

    if (!window.isSecureContext) {
      if (status) {
        status.textContent = "Paneli duhet të hapet përmes HTTPS.";
      }
      return null;
    }

    try {
      serviceWorkerRegistration =
        await navigator.serviceWorker.register("/service-worker.js", {
          scope: "/"
        });

      await navigator.serviceWorker.ready;

      console.log("REX ADMIN: Service Worker aktiv.");

      return serviceWorkerRegistration;
    } catch (error) {
      console.error("REX Service Worker error:", error);

      if (status) {
        status.textContent = "Service Worker nuk u aktivizua.";
      }

      return null;
    }
  }

  // ==========================================
  // PUSH SUBSCRIPTION
  // ==========================================

  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - base64String.length % 4) % 4);

    const base64 = (base64String + padding)
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    const rawData = window.atob(base64);

    return Uint8Array.from(rawData, char => char.charCodeAt(0));
  }

  async function subscribeToPush() {
    const status = document.getElementById("notificationPermission");

    if (!("Notification" in window) ||
        !("PushManager" in window) ||
        !("serviceWorker" in navigator)) {
      showMessage("Ky browser nuk mbështet Push Notifications.", true);
      return;
    }

    if (!VAPID_PUBLIC_KEY) {
      showMessage("VAPID nuk është konfiguruar.", true);
      return;
    }

    try {
      const registration =
        serviceWorkerRegistration || await registerServiceWorker();

      if (!registration) {
        throw new Error("Service Worker nuk është aktiv.");
      }

      const permission = await Notification.requestPermission();

      if (permission !== "granted") {
        updateNotificationPermissionText();
        showMessage("Leja për njoftime nuk u dha.", true);
        return;
      }

      let subscription = await registration.pushManager.getSubscription();

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
        });
      }

      const subscriptionData = subscription.toJSON();

      if (!subscriptionData.endpoint ||
          !subscriptionData.keys?.p256dh ||
          !subscriptionData.keys?.auth) {
        throw new Error("Të dhënat e abonimit janë të paplota.");
      }

      // Kontrollo përdoruesin e kyçur
      const {
        data: { user },
        error: userError
      } = await db.auth.getUser();

      if (userError || !user) {
        throw new Error("Nuk u gjet përdoruesi i kyçur.");
      }

      // Kontrollo nëse pajisja është regjistruar më parë
      const { data: existing, error: lookupError } = await db
        .from("push_subscriptions")
        .select("id")
        .eq("endpoint", subscriptionData.endpoint)
        .maybeSingle();

      if (lookupError) {
        throw lookupError;
      }

      // Ruaje abonimin në Supabase
      if (!existing) {
        const { error: insertError } = await db
          .from("push_subscriptions")
          .insert({
            user_id: user.id,
            endpoint: subscriptionData.endpoint,
            p256dh: subscriptionData.keys.p256dh,
            auth: subscriptionData.keys.auth
          });

        if (insertError) {
          throw insertError;
        }
      }

      if (status) {
        status.textContent =
          "Njoftimet Push janë aktivizuar me sukses!";
      }

      showMessage("iPhone u lidh me sukses me REX ADMIN!");

      console.log("REX PUSH: Subscription saved in Supabase.");

    } catch (error) {
      console.error("REX push subscription error:", error);

      showMessage(
        "Gabim gjatë aktivizimit: " + error.message,
        true
      );
    }
  }

  // ==========================================
  // NOTIFICATION STORAGE
  // ==========================================

  function getReadNotifications() {
    try {
      const saved = JSON.parse(
        localStorage.getItem(READ_NOTIFICATIONS_KEY) || "[]"
      );

      return Array.isArray(saved) ? saved.map(String) : [];
    } catch {
      return [];
    }
  }

  function saveReadNotifications(ids) {
    localStorage.setItem(
      READ_NOTIFICATIONS_KEY,
      JSON.stringify([...new Set(ids.map(String))])
    );
  }

  function isNotificationRead(id) {
    return getReadNotifications().includes(String(id));
  }

  function markNotificationRead(id) {
    const read = getReadNotifications();

    if (!read.includes(String(id))) {
      read.push(String(id));
      saveReadNotifications(read);
    }

    updateNotificationBadge();
    renderNotifications();
  }

  function updateNotificationBadge() {
    const badge = document.getElementById("notificationBadge");
    if (!badge) return;

    const unread = allOrders.filter(order =>
      !isNotificationRead(order.id)
    ).length;

    badge.textContent = unread > 99 ? "99+" : String(unread);
    badge.style.display = unread > 0 ? "inline-block" : "none";
  }

  function renderNotifications() {
    const list = document.getElementById("notificationsList");
    if (!list) return;

    const sorted = [...allOrders].sort(
      (a, b) => new Date(b.created_at) - new Date(a.created_at)
    );

    if (!sorted.length) {
      list.innerHTML =
        '<div class="empty-message">Ende nuk ka njoftime.</div>';
      return;
    }

    list.innerHTML = sorted.map(order => {
      const read = isNotificationRead(order.id);

      return `
        <article class="notification-card ${read ? "" : "unread"}">
          <div class="notification-top">
            <div>
              <strong>
                ${read ? "Porosi" : "🔴 Porosi e re"}
                #${escapeHtml(serialNumber(order))}
              </strong>

              ${read ? "" : `
                <div class="notification-dot">
                  E PALExUAR
                </div>
              `}
            </div>

            <span class="muted">
              ${formatDate(order.created_at)}
            </span>
          </div>

          <p style="margin:12px 0 5px;">
            <b>${escapeHtml(order.customer_name)}</b>
            ka porositur:
            <b>${escapeHtml(order.product_name)}</b>
          </p>

          <p class="muted" style="margin:0;">
            ${escapeHtml(order.phone)} ·
            ${escapeHtml(order.city)} ·
            ${order.total_price == null
              ? "—"
              : Number(order.total_price).toFixed(2) + " €"}
          </p>

          <div class="notification-actions">
            <button
              type="button"
              data-open-order="${escapeHtml(order.id)}">
              Shiko porosinë
            </button>

            ${read ? "" : `
              <button
                type="button"
                data-read-notification="${escapeHtml(order.id)}">
                Shëno si të lexuar
              </button>
            `}
          </div>
        </article>
      `;
    }).join("");

    list.querySelectorAll("[data-read-notification]").forEach(button => {
      button.addEventListener("click", () => {
        markNotificationRead(button.dataset.readNotification);
      });
    });

    list.querySelectorAll("[data-open-order]").forEach(button => {
      button.addEventListener("click", () => {
        markNotificationRead(button.dataset.openOrder);
        openPage("ordersPage");
      });
    });
  }

  function markAllNotificationsRead() {
    saveReadNotifications(allOrders.map(order => order.id));

    updateNotificationBadge();
    renderNotifications();

    showMessage("Të gjitha njoftimet u shënuan si të lexuara.");
  }

  // ==========================================
  // BROWSER NOTIFICATIONS
  // ==========================================

  function updateNotificationPermissionText() {
    const status = document.getElementById("notificationPermission");
    if (!status) return;

    if (!("Notification" in window)) {
      status.textContent = "Browser-i nuk i mbështet njoftimet.";
      return;
    }

    if (Notification.permission === "granted") {
      status.textContent =
        "Leja për njoftime është aktivizuar.";
    } else if (Notification.permission === "denied") {
      status.textContent =
        "Njoftimet janë bllokuar në cilësimet e browser-it.";
    } else {
      status.textContent =
        "Njoftimet e browser-it nuk janë aktivizuar.";
    }
  }

  async function enableBrowserNotifications() {
    if (!("Notification" in window)) {
      showMessage("Browser-i nuk i mbështet njoftimet.", true);
      return;
    }

    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;

    if (isIOS && !isStandalone) {
      showMessage(
        "Shto REX ADMIN në Home Screen dhe hape aplikacionin prej aty.",
        true
      );
      return;
    }

    await subscribeToPush();
    updateNotificationPermissionText();
  }

  async function sendBrowserNotification(order) {
    if (!("Notification" in window)) return;
    if (Notification.permission !== "granted") return;

    try {
      const registration =
        serviceWorkerRegistration || await registerServiceWorker();

      if (registration) {
        await registration.showNotification(
          "AUTODIAGNOZA.REX - Porosi e re",
          {
            body:
              `${order.customer_name || "Klient i ri"} · ` +
              `${order.product_name || "Produkt i ri"}`,
            icon: "/images/rex-logo.png",
            badge: "/images/rex-logo.png",
            tag: "rex-order-" + order.id,
            data: {
              url: "/admin.html"
            }
          }
        );
      }
    } catch (error) {
      console.warn("Browser notification error:", error);
    }
  }

  // ==========================================
  // NAVIGATION
  // ==========================================

  function openPage(pageId) {
    if (!pageInfo[pageId]) return;

    document.querySelectorAll(".admin-page").forEach(page => {
      page.classList.toggle("hidden", page.id !== pageId);
    });

    document.querySelectorAll(".nav-item").forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.page === pageId
      );
    });

    document.getElementById("pageTitle").textContent =
      pageInfo[pageId].title;

    document.getElementById("pageDescription").textContent =
      pageInfo[pageId].description;

    if (pageId === "ordersPage") renderOrders();
    if (pageId === "dashboardPage") renderRecentOrders();
    if (pageId === "stockPage") renderStock();
    if (pageId === "notificationsPage") renderNotifications();
  }

  document.querySelectorAll(".nav-item[data-page]").forEach(button => {
    button.addEventListener("click", () => {
      openPage(button.dataset.page);
    });
  });

  // ==========================================
  // ORDER FILTERS
  // ==========================================

  function setupYearFilter() {
    const yearSelect = document.getElementById("filterYear");
    const selected = yearSelect.value;

    const years = [...new Set(
      allOrders
        .map(order => new Date(order.created_at).getFullYear())
        .filter(year => Number.isFinite(year))
    )].sort((a, b) => b - a);

    yearSelect.innerHTML =
      '<option value="all">Të gjitha vitet</option>' +
      years.map(year =>
        `<option value="${year}">${year}</option>`
      ).join("");

    if (years.includes(Number(selected))) {
      yearSelect.value = selected;
    }
  }

  function getFilteredOrders() {
    const query = document.getElementById("searchOrders").value
      .toLowerCase().trim();

    const selectedStatus = document.getElementById("filterStatus").value;
    const selectedMonth = document.getElementById("filterMonth").value;
    const selectedYear = document.getElementById("filterYear").value;

    return [...allOrders].filter(order => {
      const searchable = [
        order.customer_name,
        order.phone,
        order.city,
        order.address,
        order.product_name,
        order.note
      ].join(" ").toLowerCase();

      const date = new Date(order.created_at);

      const matchesQuery = !query || searchable.includes(query);
      const matchesStatus =
        selectedStatus === "all" || order.status === selectedStatus;
      const matchesMonth =
        selectedMonth === "all" ||
        date.getMonth() === Number(selectedMonth);
      const matchesYear =
        selectedYear === "all" ||
        date.getFullYear() === Number(selectedYear);

      return matchesQuery && matchesStatus && matchesMonth && matchesYear;
    });
  }

  // ==========================================
  // STATISTICS
  // ==========================================

  function updateStats() {
    document.getElementById("totalCount").textContent = allOrders.length;

    document.getElementById("newCount").textContent =
      allOrders.filter(order => order.status === "new").length;

    document.getElementById("shippedCount").textContent =
      allOrders.filter(order => order.status === "shipped").length;

    document.getElementById("deliveredCount").textContent =
      allOrders.filter(order => order.status === "delivered").length;
  }

  // ==========================================
  // ORDER CARD
  // ==========================================

  function orderCard(order) {
    const id = escapeHtml(order.id);
    const color = statusColor(order.status);

    return `
      <article style="
        border:1px solid #303030;
        border-radius:12px;
        padding:17px;
        margin:13px 0;
        background:#101010;
      ">
        <div style="
          display:flex;
          justify-content:space-between;
          align-items:flex-start;
          gap:12px;
          flex-wrap:wrap;
        ">
          <div>
            <h3 style="margin:0 0 5px;font-size:17px;">
              #${escapeHtml(serialNumber(order))} ·
              ${escapeHtml(order.product_name)}
            </h3>

            <div style="color:#aaa;font-size:12px;">
              ${formatDate(order.created_at)}
            </div>

            <div style="
              display:inline-block;
              margin-top:9px;
              padding:5px 10px;
              border-radius:20px;
              background:${color}20;
              color:${color};
              font-size:12px;
              font-weight:bold;
            ">
              ${escapeHtml(statusLabel(order.status))}
            </div>
          </div>

          <strong style="font-size:19px;">
            ${order.total_price == null
              ? "—"
              : Number(order.total_price).toFixed(2) + " €"}
          </strong>
        </div>

        <div style="
          display:grid;
          grid-template-columns:repeat(auto-fit,minmax(190px,1fr));
          gap:12px;
          margin:18px 0;
          color:#ddd;
        ">
          <div><b>Klienti:</b><br>${escapeHtml(order.customer_name)}</div>
          <div><b>Telefoni:</b><br>${escapeHtml(order.phone)}</div>
          <div><b>Qyteti:</b><br>${escapeHtml(order.city)}</div>
          <div><b>Adresa:</b><br>${escapeHtml(order.address)}</div>
          <div><b>Sasia:</b><br>${escapeHtml(order.quantity)}</div>
          <div><b>Pagesa:</b><br>Pagesë në dorëzim</div>

          ${order.note ? `
            <div style="grid-column:1/-1;">
              <b>Shënim i klientit:</b><br>
              ${escapeHtml(order.note)}
            </div>
          ` : ""}
        </div>

        <div style="
          display:flex;
          align-items:flex-end;
          gap:12px;
          flex-wrap:wrap;
          border-top:1px solid #303030;
          padding-top:14px;
        ">
          <div style="flex:1;min-width:180px;">
            <label style="display:block;margin:0 0 6px;color:#aaa;font-size:12px;">
              Ndrysho statusin
            </label>

            <select data-status-id="${id}" style="width:100%;max-width:260px;">
              ${statuses.map(status => `
                <option value="${status}"
                  ${order.status === status ? "selected" : ""}>
                  ${statusLabel(status)}
                </option>
              `).join("")}
            </select>
          </div>

          <button type="button" data-delete-id="${id}" style="
            background:#3a1517;
            color:#ff8c8c;
            border:1px solid #652529;
            border-radius:8px;
            padding:11px 15px;
            font-weight:bold;
          ">
            🗑 Fshi porosinë
          </button>
        </div>
      </article>
    `;
  }

  // ==========================================
  // DASHBOARD - RECENT ORDERS
  // ==========================================

  function renderRecentOrders() {
    const page = document.getElementById("dashboardPage");
    if (!page) return;

    let recentBox = document.getElementById("recentOrders");

    if (!recentBox) {
      recentBox = document.createElement("section");
      recentBox.id = "recentOrders";
      recentBox.className = "section-card";
      recentBox.style.marginTop = "20px";
      page.appendChild(recentBox);
    }

    const recent = [...allOrders]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, 5);

    recentBox.innerHTML = `
      <div class="section-heading">
        <h3>▤ Porositë e fundit</h3>
        <button type="button" id="seeAllOrders" class="refresh">
          Shiko të gjitha →
        </button>
      </div>

      ${recent.length
        ? recent.map(order => orderCard(order)).join("")
        : '<div class="empty-message">Ende nuk ka porosi.</div>'
      }
    `;

    document.getElementById("seeAllOrders").addEventListener(
      "click",
      () => openPage("ordersPage")
    );

    attachOrderActions(recentBox);
  }

  // ==========================================
  // ORDERS
  // ==========================================

  function renderOrders() {
    const list = document.getElementById("ordersList");
    const filtered = getFilteredOrders();

    if (!filtered.length) {
      list.innerHTML =
        '<div class="empty-message">Nuk ka porosi për këtë filtër.</div>';
      return;
    }

    list.innerHTML = filtered.map(orderCard).join("");
    attachOrderActions(list);
  }

  function attachOrderActions(container) {
    container.querySelectorAll("select[data-status-id]").forEach(select => {
      select.addEventListener("change", async () => {
        await updateStatus(select.dataset.statusId, select.value, select);
      });
    });

    container.querySelectorAll("button[data-delete-id]").forEach(button => {
      button.addEventListener("click", async () => {
        await deleteOrder(button.dataset.deleteId, button);
      });
    });
  }

  async function loadOrders() {
    if (busy) return;

    busy = true;

    const list = document.getElementById("ordersList");
    list.innerHTML = '<p class="muted">Duke ngarkuar porositë...</p>';

    const { data, error } = await db
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false });

    busy = false;

    if (error) {
      list.innerHTML = `
        <div class="empty-message">
          Nuk u ngarkuan porositë: ${escapeHtml(error.message)}
        </div>`;

      showMessage("Gabim gjatë ngarkimit të porosive.", true);
      return;
    }

    allOrders = data || [];

    updateStats();
    setupYearFilter();
    updateNotificationBadge();

    renderOrders();
    renderRecentOrders();
    renderNotifications();
  }

  async function updateStatus(id, newStatus, select) {
    const order = allOrders.find(
      item => String(item.id) === String(id)
    );

    if (!order || !statuses.includes(newStatus)) return;

    const previousStatus = order.status;
    select.disabled = true;

    const { data, error } = await db
      .from("orders")
      .update({ status: newStatus })
      .eq("id", id)
      .select("id,status")
      .maybeSingle();

    select.disabled = false;

    if (error || !data) {
      select.value = previousStatus;

      showMessage(
        error
          ? "Statusi nuk u ndryshua: " + error.message
          : "Ndryshimi nuk u ruajt. Kontrolloni lejet në Supabase.",
        true
      );

      return;
    }

    order.status = newStatus;

    updateStats();
    renderOrders();
    renderRecentOrders();

    showMessage("Statusi i porosisë u ndryshua me sukses.");
  }

  async function deleteOrder(id, button) {
    const order = allOrders.find(
      item => String(item.id) === String(id)
    );

    if (!order) return;

    const confirmed = window.confirm(
      `A jeni i sigurt që dëshironi të fshini porosinë e ${order.customer_name}? Ky veprim nuk mund të kthehet.`
    );

    if (!confirmed) return;

    button.disabled = true;
    button.textContent = "Duke fshirë...";

    const { data, error } = await db
      .from("orders")
      .delete()
      .eq("id", id)
      .select("id")
      .maybeSingle();

    if (error || !data) {
      button.disabled = false;
      button.textContent = "🗑 Fshi porosinë";

      showMessage(
        error
          ? "Porosia nuk u fshi: " + error.message
          : "Porosia nuk u fshi. Kontrolloni lejet në Supabase.",
        true
      );

      return;
    }

    allOrders = allOrders.filter(
      item => String(item.id) !== String(id)
    );

    updateStats();
    updateNotificationBadge();

    renderOrders();
    renderRecentOrders();
    renderNotifications();

    showMessage("Porosia u fshi me sukses.");
  }

  // ==========================================
  // SUPABASE REALTIME
  // ==========================================

  function setupRealtime() {
    if (realtimeChannel) {
      db.removeChannel(realtimeChannel);
      realtimeChannel = null;
    }

    realtimeChannel = db
      .channel("rex-admin-orders")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "orders"
        },
        async payload => {
          if (payload.eventType === "INSERT") {
            const order = payload.new;

            if (!allOrders.some(
              item => String(item.id) === String(order.id)
            )) {
              allOrders.unshift(order);

              updateStats();
              setupYearFilter();
              updateNotificationBadge();

              renderOrders();
              renderRecentOrders();
              renderNotifications();

              showMessage(
                "Porosi e re nga " +
                (order.customer_name || "klient i ri") + "!"
              );

              sendBrowserNotification(order);
            }
          } else {
            await loadOrders();
          }
        }
      )
      .subscribe(status => {
        if (status === "SUBSCRIBED") {
          console.log("REX ADMIN: Realtime aktiv.");
        }

        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.warn("REX ADMIN: Realtime connection error.");
        }
      });
  }

  // ==========================================
  // PRODUCTS AND STOCK
  // ==========================================

  async function loadStock() {
    const list = document.getElementById("stockList");

    list.innerHTML =
      '<div class="empty-message">Duke ngarkuar produktet...</div>';

    const { data, error } = await db
      .from("product_stock")
      .select("*")
      .order("product_id");

    if (error) {
      list.innerHTML = `
        <div class="empty-message">
          Nuk u ngarkua stoku: ${escapeHtml(error.message)}
        </div>`;
      return;
    }

    const metaResult = await db.from("products").select("*");
    if (metaResult.error) {
      list.innerHTML = `<div class="empty-message">U ngarkua stoku, por jo katalogu: ${escapeHtml(metaResult.error.message)}</div>`;
      return;
    }
    const metadata = new Map((metaResult.data || []).map(item => [item.id, item]));
    allProducts = (data || []).map(item => ({ ...item, ...(metadata.get(item.product_id) || {}) }));
    renderStock();
  }

  function renderStock() {
    const list = document.getElementById("stockList");

    if (!allProducts.length) {
      list.innerHTML =
        '<div class="empty-message">Nuk u gjet asnjë produkt në bazën e të dhënave.</div>';
      return;
    }

    list.innerHTML = `
      <div class="stock-grid">
        ${allProducts.map(product => {
          const inStock = product.in_stock === true;
          const regular = product.regular_price == null ? "" : Number(product.regular_price);
          const sale = product.sale_price == null ? "" : Number(product.sale_price);
          const currentPreview = sale !== "" && Number.isFinite(sale)
            ? sale
            : regular;

          return `
            <article class="stock-item">
              <h4>${escapeHtml(
                product.product_name ||
                productNames[product.product_id] ||
                product.product_id
              )}</h4>

              <p>${escapeHtml(product.category || "Produkte")} · ${product.is_active === false ? "I fshehur nga dyqani" : "Aktiv në dyqan"}</p>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0 14px;">
                <button type="button" class="stock-toggle" data-edit-product="${escapeHtml(product.product_id)}">✎ Ndrysho produktin</button>
                <button type="button" class="stock-toggle" data-toggle-active="${escapeHtml(product.product_id)}">${product.is_active === false ? "Shfaq në dyqan" : "Fshih nga dyqani"}</button>
                <button type="button" class="stock-toggle" data-delete-product="${escapeHtml(product.product_id)}" style="border-color:#9b3030;color:#ff7777;">Fshi</button>
              </div>

              <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:15px 0;">
                <div>
                  <label for="regular-${escapeHtml(product.product_id)}" style="display:block;margin:0 0 6px;color:#ccc;font-size:12px;">Çmimi i vjetër / normal (€)</label>
                  <input id="regular-${escapeHtml(product.product_id)}" data-regular-price="${escapeHtml(product.product_id)}" type="number" min="0.01" max="99999" step="0.01" inputmode="decimal" placeholder="p.sh. 70" value="${regular === "" ? "" : escapeHtml(regular)}">
                </div>
                <div>
                  <label for="sale-${escapeHtml(product.product_id)}" style="display:block;margin:0 0 6px;color:#ccc;font-size:12px;">Çmimi aktual / oferta (€)</label>
                  <input id="sale-${escapeHtml(product.product_id)}" data-sale-price="${escapeHtml(product.product_id)}" type="number" min="0.01" max="99999" step="0.01" inputmode="decimal" placeholder="Lëre bosh pa ofertë" value="${sale === "" ? "" : escapeHtml(sale)}">
                </div>
              </div>

              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:14px;padding:10px;background:#111;border:1px solid #303030;border-radius:9px;">
                <span style="color:#999;font-size:12px;">Pamja në faqe:</span>
                <strong style="font-size:17px;">
                  ${sale !== "" && Number.isFinite(sale) && regular !== "" && sale < regular
                    ? `<span style="color:#999;text-decoration:line-through;font-size:13px;margin-right:7px;">${regular.toFixed(2)} €</span><span style="color:#5ce39a;">${sale.toFixed(2)} €</span>`
                    : currentPreview !== "" && Number.isFinite(Number(currentPreview))
                      ? `<span style="color:#5ce39a;">${Number(currentPreview).toFixed(2)} €</span>`
                      : '<span style="color:#999;font-size:12px;">Vendosni çmimin</span>'}
                </strong>
              </div>

              <div style="display:flex;gap:9px;flex-wrap:wrap;margin-bottom:14px;">
                <button type="button" class="primary" data-save-prices="${escapeHtml(product.product_id)}" style="flex:1;min-width:130px;">Ruaj çmimet</button>
              </div>

              <div style="display:flex;align-items:end;gap:9px;flex-wrap:wrap;margin:12px 0;padding:11px;background:#111;border:1px solid #303030;border-radius:9px;">
                <label style="display:grid;gap:6px;flex:1;min-width:130px;color:#ccc;font-size:12px;">Sasia në magazinë
                  <input type="number" min="0" max="99999" step="1" inputmode="numeric" data-stock-quantity="${escapeHtml(product.product_id)}" value="${Math.max(0, Number(product.quantity ?? (inStock ? 1 : 0)))}">
                </label>
                <button type="button" class="primary" data-save-quantity="${escapeHtml(product.product_id)}">Ruaj sasinë</button>
              </div>

              <div class="stock-actions">
                <span class="stock-status ${inStock ? "" : "out"}">
                  ${inStock ? "● IN STOCK" : "● OUT OF STOCK"}
                </span>

                <button
                  type="button"
                  class="stock-toggle"
                  data-stock-id="${escapeHtml(product.product_id)}"
                >
                  ${inStock ? "Shëno OUT OF STOCK" : "Shëno IN STOCK"}
                </button>
              </div>
            </article>
          `;
        }).join("")}
      </div>
    `;

    list.querySelectorAll("[data-stock-id]").forEach(button => {
      button.addEventListener("click", async () => {
        await toggleStock(button.dataset.stockId, button);
      });
    });
    list.querySelectorAll("[data-save-quantity]").forEach(button => {
      button.addEventListener("click", async () => {
        await saveStockQuantity(button.dataset.saveQuantity, button);
      });
    });

    list.querySelectorAll("[data-save-prices]").forEach(button => {
      button.addEventListener("click", async () => {
        await saveProductPrices(button.dataset.savePrices, button);
      });
    });
    list.querySelectorAll("[data-edit-product]").forEach(button => button.addEventListener("click", () => beginProductEdit(button.dataset.editProduct)));
    list.querySelectorAll("[data-toggle-active]").forEach(button => button.addEventListener("click", () => toggleProductActive(button.dataset.toggleActive)));
    list.querySelectorAll("[data-delete-product]").forEach(button => button.addEventListener("click", () => deleteProduct(button.dataset.deleteProduct)));
  }

  // PRODUCT CATALOG CRUD
  const pmForm = document.getElementById("productManagerForm");
  const pmName = document.getElementById("pmName");
  const pmIdPreview = document.getElementById("pmIdPreview");
  const pmOriginalId = document.getElementById("pmOriginalId");
  const pmSaveButton = document.getElementById("pmSaveButton");
  const pmCancelEdit = document.getElementById("pmCancelEdit");
  const slugify = value => String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0,70);
  if (pmName) pmName.addEventListener("input", () => { if (!pmOriginalId.value) pmIdPreview.value = slugify(pmName.value); });
  if (pmCancelEdit) pmCancelEdit.addEventListener("click", resetProductForm);

  function resetProductForm() {
    if (!pmForm) return;
    pmForm.reset(); pmOriginalId.value = ""; pmIdPreview.value = "";
    document.getElementById("pmActive").checked = true;
    document.getElementById("pmQuantity").value = "0";
    pmSaveButton.textContent = "Ruaj produktin"; pmCancelEdit.style.display = "none";
  }

  function beginProductEdit(id) {
    const item = allProducts.find(product => product.product_id === id);
    if (!item) return;
    pmOriginalId.value = id; pmName.value = item.name || item.product_name || "";
    pmIdPreview.value = id; pmCategory.value = item.category || "other";
    document.getElementById("pmDescription").value = item.description || "";
    document.getElementById("pmRegular").value = item.regular_price ?? "";
    document.getElementById("pmSale").value = item.sale_price ?? "";
    document.getElementById("pmQuantity").value = Math.max(0, Number(item.quantity ?? (item.in_stock ? 1 : 0)));
    document.getElementById("pmActive").checked = item.is_active !== false;
    document.getElementById("pmImage").value = "";
    pmSaveButton.textContent = "Ruaj ndryshimet"; pmCancelEdit.style.display = "inline-flex";
    pmForm.scrollIntoView({behavior:"smooth",block:"center"});
  }

  async function uploadProductImage(file, id) {
    if (!file) return null;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Lejohen vetëm fotografi PNG, JPG ose WebP.");
    if (file.size > 6 * 1024 * 1024) throw new Error("Fotografia duhet të jetë maksimum 6 MB.");
    const extension = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
    const path = `${id}/${Date.now()}.${extension}`;
    const { error } = await db.storage.from("product-images").upload(path, file, {upsert:true,contentType:file.type});
    if (error) throw error;
    const { data } = db.storage.from("product-images").getPublicUrl(path);
    return data.publicUrl;
  }

  if (pmForm) pmForm.addEventListener("submit", async event => {
    event.preventDefault();
    const name = pmName.value.trim();
    const originalId = pmOriginalId.value;
    const id = originalId || slugify(name);
    const regular = Number(document.getElementById("pmRegular").value);
    const saleRaw = document.getElementById("pmSale").value.trim();
    const sale = saleRaw === "" ? null : Number(saleRaw);
    if (!name || !id || !Number.isFinite(regular) || regular <= 0 || (sale !== null && (!Number.isFinite(sale) || sale <= 0 || sale >= regular))) {
      showMessage("Kontrollo emrin dhe çmimet. Oferta duhet të jetë më e ulët se çmimi normal.", true); return;
    }
    pmSaveButton.disabled = true; pmSaveButton.textContent = "Duke ruajtur...";
    try {
      const quantity = Number(document.getElementById("pmQuantity").value);
      if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99999) throw new Error("Sasia duhet të jetë numër i plotë nga 0 deri në 99999.");
      const existing = allProducts.find(item => item.product_id === id);
      let imageUrl = existing?.image_url || "";
      const file = document.getElementById("pmImage").files[0];
      if (file) imageUrl = await uploadProductImage(file, id);
      const metadata = {id,name,category:document.getElementById("pmCategory").value,description:document.getElementById("pmDescription").value.trim(),image_url:imageUrl,is_active:document.getElementById("pmActive").checked,updated_at:new Date().toISOString()};
      const {error:metaError} = await db.from("products").upsert(metadata,{onConflict:"id"});
      if (metaError) throw metaError;
      const stock = {product_id:id,product_name:name,quantity,in_stock:quantity > 0,regular_price:Number(regular.toFixed(2)),sale_price:sale === null ? null : Number(sale.toFixed(2)),updated_at:new Date().toISOString()};
      const {error:stockError} = await db.from("product_stock").upsert(stock,{onConflict:"product_id"});
      if (stockError) throw stockError;
      resetProductForm(); await loadStock();
      showMessage(originalId ? "Produkti u përditësua me sukses." : "Produkti i ri u shtua me sukses.");
    } catch (error) {
      showMessage("Produkti nuk u ruajt: " + error.message, true);
    } finally { pmSaveButton.disabled = false; pmSaveButton.textContent = pmOriginalId.value ? "Ruaj ndryshimet" : "Ruaj produktin"; }
  });

  async function toggleProductActive(id) {
    const item = allProducts.find(product => product.product_id === id); if (!item) return;
    const {error} = await db.from("products").update({is_active:item.is_active === false,updated_at:new Date().toISOString()}).eq("id",id);
    if (error) { showMessage("Nuk u ndryshua publikimi: " + error.message,true); return; }
    await loadStock(); showMessage("Publikimi i produktit u ndryshua.");
  }

  async function deleteProduct(id) {
    const item = allProducts.find(product => product.product_id === id); if (!item) return;
    if (!confirm(`A je i sigurt që dëshiron ta fshish produktin ${item.name || item.product_name || id}?`)) return;
    const {error} = await db.from("products").delete().eq("id",id);
    if (error) { showMessage("Produkti nuk u fshi: " + error.message,true); return; }
    const {error:stockError} = await db.from("product_stock").delete().eq("product_id",id);
    if (stockError) { showMessage("Produkti u hoq nga katalogu, por rreshti i stokut nuk u fshi: " + stockError.message,true); return; }
    await loadStock(); showMessage("Produkti u fshi nga katalogu.");
  }

  async function saveProductPrices(productId, button) {
    const regularInput = document.querySelector(`[data-regular-price="${CSS.escape(productId)}"]`);
    const saleInput = document.querySelector(`[data-sale-price="${CSS.escape(productId)}"]`);
    const product = allProducts.find(item => item.product_id === productId);

    if (!product || !regularInput || !saleInput) return;

    const regularRaw = regularInput.value.trim();
    const saleRaw = saleInput.value.trim();
    const regularPrice = regularRaw === "" ? NaN : Number(regularRaw);
    const salePrice = saleRaw === "" ? null : Number(saleRaw);

    if (!Number.isFinite(regularPrice) || regularPrice <= 0 || regularPrice > 99999) {
      showMessage("Vendosni një çmim normal të vlefshëm më të madh se 0 €.", true);
      regularInput.focus();
      return;
    }

    if (salePrice !== null && (!Number.isFinite(salePrice) || salePrice <= 0 || salePrice >= regularPrice || salePrice > 99999)) {
      showMessage("Çmimi i ofertës duhet të jetë më i ulët se çmimi normal.", true);
      saleInput.focus();
      return;
    }

    button.disabled = true;
    button.textContent = "Duke ruajtur...";

    const { data, error } = await db
      .from("product_stock")
      .update({
        regular_price: Number(regularPrice.toFixed(2)),
        sale_price: salePrice === null ? null : Number(salePrice.toFixed(2)),
        updated_at: new Date().toISOString()
      })
      .eq("product_id", productId)
      .select("*")
      .maybeSingle();

    button.disabled = false;
    button.textContent = "Ruaj çmimet";

    if (error || !data) {
      showMessage(
        error
          ? "Çmimet nuk u ruajtën: " + error.message + ". Kontrolloni që keni ekzekutuar SQL-in për kolonat e çmimeve."
          : "Çmimet nuk u ruajtën. Kontrolloni lejet në Supabase.",
        true
      );
      return;
    }

    Object.assign(product, data);
    renderStock();
    showMessage("Çmimet u ruajtën me sukses. Faqja e dyqanit do të përditësohet automatikisht.");
  }

  async function saveStockQuantity(productId, button) {
    const input = document.querySelector(`[data-stock-quantity="${CSS.escape(productId)}"]`);
    const product = allProducts.find(item => item.product_id === productId);
    if (!input || !product) return;
    const quantity = Number(input.value);
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 99999) {
      showMessage("Sasia duhet të jetë numër i plotë nga 0 deri në 99999.", true);
      input.focus();
      return;
    }
    button.disabled = true;
    button.textContent = "Duke ruajtur...";
    const { data, error } = await db.from("product_stock")
      .update({ quantity, in_stock: quantity > 0, updated_at: new Date().toISOString() })
      .eq("product_id", productId).select("*").maybeSingle();
    button.disabled = false;
    button.textContent = "Ruaj sasinë";
    if (error || !data) {
      showMessage("Sasia nuk u ruajt: " + (error?.message || "Kontrolloni lejet në Supabase."), true);
      return;
    }
    Object.assign(product, data);
    renderStock();
    showMessage(`${product.product_name || product.name || productId}: në stok ${quantity} copë.`);
  }

  async function toggleStock(productId, button) {
    const product = allProducts.find(
      item => item.product_id === productId
    );

    if (!product) return;

    const newValue = !product.in_stock;
    const newQuantity = newValue ? Math.max(1, Number(product.quantity || 0)) : 0;

    button.disabled = true;
    button.textContent = "Duke ruajtur...";

    const { data, error } = await db
      .from("product_stock")
      .update({
        quantity: newQuantity,
        in_stock: newValue,
        updated_at: new Date().toISOString()
      })
      .eq("product_id", productId)
      .select("*")
      .maybeSingle();

    button.disabled = false;

    if (error || !data) {
      showMessage(
        error
          ? "Stoku nuk u ndryshua: " + error.message
          : "Ndryshimi i stokut nuk u ruajt. Kontrolloni lejet në Supabase.",
        true
      );

      renderStock();
      return;
    }

    Object.assign(product, data);
    renderStock();

    showMessage(
      `${product.product_name || productNames[productId]}: ` +
      `${newValue ? "IN STOCK" : "OUT OF STOCK"}`
    );
  }

  // ==========================================
  // LOGIN
  // ==========================================

  document.getElementById("loginForm").addEventListener(
    "submit",
    async event => {
      event.preventDefault();

      const button = document.getElementById("loginButton");

      button.disabled = true;
      button.textContent = "Duke u kyçur...";
      loginError.textContent = "";

      const { error } = await db.auth.signInWithPassword({
        email: document.getElementById("email").value.trim(),
        password: document.getElementById("password").value
      });

      button.disabled = false;
      button.textContent = "HYR NË PANEL";

      if (error) {
        loginError.textContent = "Email ose fjalëkalim i pasaktë.";
        return;
      }

      loginCard.classList.add("hidden");
      dashboard.classList.remove("hidden");

      openPage("dashboardPage");

      setupRealtime();

      await Promise.all([
        loadOrders(),
        loadStock()
      ]);

      await registerServiceWorker();
      updateNotificationPermissionText();
    }
  );

  // ==========================================
  // LOGOUT
  // ==========================================

  document.getElementById("logoutButton").addEventListener(
    "click",
    async () => {
      if (realtimeChannel) {
        await db.removeChannel(realtimeChannel);
        realtimeChannel = null;
      }

      await db.auth.signOut();

      allOrders = [];
      allProducts = [];

      updateNotificationBadge();

      dashboard.classList.add("hidden");
      loginCard.classList.remove("hidden");

      document.getElementById("password").value = "";
      loginError.textContent = "";
    }
  );

  // ==========================================
  // CONTROLS
  // ==========================================

  document.getElementById("refreshButton").addEventListener(
    "click",
    loadOrders
  );

  document.getElementById("searchOrders").addEventListener(
    "input",
    renderOrders
  );

  document.getElementById("filterStatus").addEventListener(
    "change",
    renderOrders
  );

  document.getElementById("filterMonth").addEventListener(
    "change",
    renderOrders
  );

  document.getElementById("filterYear").addEventListener(
    "change",
    renderOrders
  );

  document.getElementById("markAllReadButton").addEventListener(
    "click",
    markAllNotificationsRead
  );

  document.getElementById("enableBrowserNotifications").addEventListener(
    "click",
    enableBrowserNotifications
  );

  // ==========================================
  // INITIAL STATE
  // ==========================================

  loginCard.classList.remove("hidden");
  dashboard.classList.add("hidden");

  db.auth.signOut();

})();
