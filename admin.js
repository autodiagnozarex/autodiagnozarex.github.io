(function () {
  const cfg = window.REX_SUPABASE_CONFIG || {};
  const configured = cfg.url && cfg.anonKey && !cfg.url.includes("PASTE_") && !cfg.anonKey.includes("PASTE_");
  const loginCard = document.getElementById("loginCard");
  const dashboard = document.getElementById("dashboard");
  const loginError = document.getElementById("loginError");
  if (!configured || !window.supabase) {
    loginError.textContent = "Konfiguro fillimisht supabase-config.js.";
    return;
  }
  const db = window.supabase.createClient(cfg.url, cfg.anonKey);
  let allOrders = [];

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  }
  function statusLabel(status) {
    return ({new:"E re",confirmed:"E konfirmuar",shipped:"E dërguar",delivered:"E dorëzuar",cancelled:"E anuluar"})[status] || status;
  }
  function formatDate(value) {
    return new Date(value).toLocaleString("sq-AL", {dateStyle:"medium",timeStyle:"short"});
  }
  function render() {
    const query = document.getElementById("searchOrders").value.toLowerCase().trim();
    const status = document.getElementById("filterStatus").value;
    const filtered = allOrders.filter(o => {
      const text = [o.customer_name,o.phone,o.city,o.address,o.product_name].join(" ").toLowerCase();
      return (!query || text.includes(query)) && (status === "all" || o.status === status);
    });
    document.getElementById("totalCount").textContent = allOrders.length;
    document.getElementById("newCount").textContent = allOrders.filter(o=>o.status==="new").length;
    document.getElementById("shippedCount").textContent = allOrders.filter(o=>o.status==="shipped").length;
    document.getElementById("deliveredCount").textContent = allOrders.filter(o=>o.status==="delivered").length;
    const list = document.getElementById("ordersList");
    if (!filtered.length) { list.innerHTML = '<p class="muted">Nuk ka porosi për këtë filtër.</p>'; return; }
    list.innerHTML = filtered.map(o => `
      <article class="order">
        <div class="order-head"><div><h3>#${o.id} · ${escapeHtml(o.product_name)}</h3><span class="muted">${escapeHtml(formatDate(o.created_at))}</span></div>
          <strong>${o.total_price == null ? "—" : Number(o.total_price).toFixed(2)+" €"}</strong></div>
        <div class="details">
          <div><b>Klienti:</b> ${escapeHtml(o.customer_name)}</div><div><b>Telefoni:</b> ${escapeHtml(o.phone)}</div>
          <div><b>Qyteti:</b> ${escapeHtml(o.city)}</div><div><b>Adresa:</b> ${escapeHtml(o.address)}</div>
          <div><b>Sasia:</b> ${escapeHtml(o.quantity)}</div><div><b>Pagesa:</b> Pagesë në dorëzim</div>
          ${o.note ? `<div><b>Shënim:</b> ${escapeHtml(o.note)}</div>` : ""}
        </div>
        <label for="status-${o.id}" class="muted">Statusi i porosisë</label>
        <select class="status" id="status-${o.id}" data-id="${o.id}">
          ${["new","confirmed","shipped","delivered","cancelled"].map(s=>`<option value="${s}" ${o.status===s?"selected":""}>${statusLabel(s)}</option>`).join("")}
        </select>
      </article>`).join("");
    list.querySelectorAll("select[data-id]").forEach(sel => sel.addEventListener("change", () => updateStatus(sel.dataset.id, sel.value)));
  }
  async function loadOrders() {
    document.getElementById("ordersList").innerHTML = '<p class="muted">Duke ngarkuar...</p>';
    const {data,error} = await db.from("orders").select("*").order("created_at",{ascending:false});
    if (error) { document.getElementById("ordersList").innerHTML = '<p class="error">Nuk u ngarkuan porositë. Kontrollo politikat e bazës së të dhënave.</p>'; return; }
    allOrders = data || [];
    render();
  }
  async function updateStatus(id, status) {
    const {error} = await db.from("orders").update({status:status}).eq("id",id);
    if (error) { alert("Statusi nuk u ndryshua."); return; }
    const item = allOrders.find(o=>String(o.id)===String(id));
    if (item) item.status = status;
    render();
  }
  document.getElementById("loginForm").addEventListener("submit", async e => {
    e.preventDefault();
    const button = document.getElementById("loginButton");
    button.disabled = true; loginError.textContent = "";
    const {error} = await db.auth.signInWithPassword({
      email:document.getElementById("email").value.trim(),
      password:document.getElementById("password").value
    });
    button.disabled = false;
    if (error) { loginError.textContent = "Email ose fjalëkalim i pasaktë."; return; }
    loginCard.classList.add("hidden"); dashboard.classList.remove("hidden"); loadOrders();
  });
  document.getElementById("logoutButton").addEventListener("click", async () => {
    await db.auth.signOut(); dashboard.classList.add("hidden"); loginCard.classList.remove("hidden");
  });
  document.getElementById("refreshButton").addEventListener("click", loadOrders);
  document.getElementById("searchOrders").addEventListener("input", render);
  document.getElementById("filterStatus").addEventListener("change", render);
  db.auth.getSession().then(({data}) => {
    if (data.session) { loginCard.classList.add("hidden"); dashboard.classList.remove("hidden"); loadOrders(); }
  });
})();