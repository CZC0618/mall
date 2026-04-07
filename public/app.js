/* ===== Auth & Request Helpers ===== */
const TOKEN_KEY = "shop_token";
const USER_KEY = "shop_user";

function getToken() { return localStorage.getItem(TOKEN_KEY); }
function getUser() { try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; } }
function isLoggedIn() { return !!getToken() && !!getUser(); }

async function request(url, options) {
  const token = getToken();
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    ...options
  });
  if (res.status === 401) { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); window.location.href = "/login"; return; }
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "请求失败");
  return data;
}

function showToast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => t.classList.add("hidden"), 2400);
}

function showModal(title, html) {
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalBody").innerHTML = html;
  document.getElementById("modalOverlay").classList.remove("hidden");
}
function hideModal() { document.getElementById("modalOverlay").classList.add("hidden"); }

function escHtml(s) { const d = document.createElement("div"); d.textContent = s; return d.innerHTML; }
function formatPrice(p) { return Number(p).toFixed(0) + " 积分"; }
function getStatusClass(s) {
  if (s === "待兑换" || s === "待付款") return "pending";
  if (s === "待发货") return "paid";
  if (s === "已发货") return "shipped";
  if (s === "已完成") return "done";
  if (s === "已取消") return "cancelled";
  return "";
}
function tagClass(t) {
  if (t === "热卖" || t === "爆款") return "hot";
  if (t === "新品") return "new";
  if (t === "促销" || t === "特惠") return "sale";
  return "default";
}

/* ===== State ===== */
let categories = [];
let currentCategory = "";
let currentSort = "";
let currentKeyword = "";

/* ===== Init ===== */
async function init() {
  // User area
  updateUserUI();
  document.getElementById("logoutBtn").addEventListener("click", async () => {
    try { await request("/api/logout", { method: "POST" }); } catch {}
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    updateUserUI();
    navigate();
  });

  // Search
  document.getElementById("searchBtn").addEventListener("click", doSearch);
  document.getElementById("searchInput").addEventListener("keydown", (e) => { if (e.key === "Enter") doSearch(); });

  // Modal close
  document.getElementById("modalClose").addEventListener("click", hideModal);
  document.getElementById("modalOverlay").addEventListener("click", (e) => { if (e.target === e.currentTarget) hideModal(); });

  // Load categories
  try {
    categories = await fetch("/api/categories").then((r) => r.json());
    renderCategoryBar();
  } catch {}

  // Cart badge
  if (isLoggedIn()) { try { const c = await request("/api/cart"); updateCartBadge(c.length); } catch {} }

  // Router
  window.addEventListener("hashchange", navigate);
  navigate();
}

function updateUserUI() {
  const user = getUser();
  if (user) {
    document.getElementById("loginLink").classList.add("hidden");
    document.getElementById("userMenu").classList.remove("hidden");
    document.getElementById("headerUserName").textContent = user.name || user.username;
  } else {
    document.getElementById("loginLink").classList.remove("hidden");
    document.getElementById("userMenu").classList.add("hidden");
  }
}

function updateCartBadge(count) {
  const badge = document.getElementById("headerCartCount");
  if (count > 0) { badge.textContent = count; badge.classList.remove("hidden"); } else { badge.classList.add("hidden"); }
}

function doSearch() {
  currentKeyword = document.getElementById("searchInput").value.trim();
  currentCategory = "";
  location.hash = "#shop";
  renderShop();
}

/* ===== Category Bar ===== */
function renderCategoryBar() {
  const bar = document.getElementById("categoryBar");
  bar.innerHTML = '<div class="cat-inner" id="catInner">' +
    '<div class="cat-item' + (!currentCategory ? " active" : "") + '" data-id="">' +
    '<span class="cat-icon">🏠</span>全部' +
    '</div>' +
    categories.map((c) =>
      '<div class="cat-item' + (currentCategory === c.id ? " active" : "") + '" data-id="' + c.id + '">' +
      '<span class="cat-icon">' + c.icon + '</span>' + escHtml(c.name) +
      '</div>'
    ).join("") +
    '</div>';
  bar.querySelectorAll(".cat-item").forEach((el) => {
    el.addEventListener("click", () => {
      currentCategory = el.dataset.id;
      currentKeyword = "";
      document.getElementById("searchInput").value = "";
      location.hash = "#shop";
      renderCategoryBar();
      renderShop();
    });
  });
}

/* ===== Router ===== */
function navigate() {
  const hash = location.hash || "#home";
  const routes = {
    "#home": renderHome,
    "#shop": renderShop,
    "#cart": () => { if (!requireAuth()) return; renderCart(); },
    "#orders": () => { if (!requireAuth()) return; renderOrders(); },
    "#addresses": () => { if (!requireAuth()) return; renderAddresses(); },
    "#profile": () => { if (!requireAuth()) return; renderProfile(); }
  };
  const fn = routes[hash];
  if (fn) fn(); else renderHome();
}

function requireAuth() {
  if (!isLoggedIn()) { window.location.href = "/login"; return false; }
  return true;
}

/* ===== Home Page ===== */
async function renderHome() {
  const main = document.getElementById("mainContent");
  main.innerHTML = '<div class="loading">加载中...</div>';
  try {
    const products = await fetch("/api/products").then((r) => r.json());
    const hot = products.filter((p) => p.sales >= 1000).slice(0, 8);
    const newest = [...products].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 8);

    main.innerHTML =
      '<div class="banner"><h2>员工福利商城</h2><p>企业员工专属积分福利，优选好物随心兑</p>' +
      '<a href="#shop" class="banner-btn">立即兑换</a></div>' +

      '<div class="section"><div class="section-header"><h2>热卖爆款</h2><a href="#shop" class="more">查看全部 &gt;</a></div>' +
      '<div class="product-grid">' + hot.map(productCardHtml).join("") + '</div></div>' +

      '<div class="section"><div class="section-header"><h2>新品上架</h2><a href="#shop" class="more">查看全部 &gt;</a></div>' +
      '<div class="product-grid">' + newest.map(productCardHtml).join("") + '</div></div>';

    bindProductCards(main);
  } catch (err) { main.innerHTML = '<div class="empty-state"><div class="empty-icon">😵</div><h3>加载失败</h3><p>' + escHtml(err.message) + '</p></div>'; }
}

/* ===== Shop Page ===== */
async function renderShop() {
  const main = document.getElementById("mainContent");
  main.innerHTML = '<div class="loading">加载中...</div>';
  try {
    let url = "/api/products?";
    if (currentCategory) url += "categoryId=" + encodeURIComponent(currentCategory) + "&";
    if (currentKeyword) url += "keyword=" + encodeURIComponent(currentKeyword) + "&";
    if (currentSort) url += "sort=" + encodeURIComponent(currentSort) + "&";
    const products = await fetch(url).then((r) => r.json());

    const sortBtns = [
      { key: "", label: "综合" },
      { key: "sales", label: "销量" },
      { key: "price_asc", label: "积分↑" },
      { key: "price_desc", label: "积分↓" },
      { key: "newest", label: "最新" }
    ];

    main.innerHTML =
      '<div class="section">' +
      (currentKeyword ? '<div class="section-header"><h2>搜索: "' + escHtml(currentKeyword) + '"</h2><span class="more">找到 ' + products.length + ' 件商品</span></div>' :
        '<div class="section-header"><h2>' + (currentCategory ? escHtml((categories.find((c) => c.id === currentCategory) || {}).name || "商品列表") : "全部商品") + '</h2></div>') +
      '<div style="margin-bottom:16px;display:flex;gap:8px;flex-wrap:wrap;">' +
      sortBtns.map((s) => '<button class="btn sm' + (currentSort === s.key ? " primary" : "") + '" data-sort="' + s.key + '">' + s.label + '</button>').join("") +
      '</div>' +
      (products.length ?
        '<div class="product-grid">' + products.map(productCardHtml).join("") + '</div>' :
        '<div class="empty-state"><div class="empty-icon">🔍</div><h3>暂无商品</h3><p>换个关键词试试？</p></div>'
      ) + '</div>';

    main.querySelectorAll("[data-sort]").forEach((btn) => {
      btn.addEventListener("click", () => { currentSort = btn.dataset.sort; renderShop(); });
    });
    bindProductCards(main);
  } catch (err) { main.innerHTML = '<div class="empty-state"><div class="empty-icon">😵</div><h3>加载失败</h3></div>'; }
}

/* ===== Product Card HTML ===== */
function productCardHtml(p) {
  const tags = (p.tags || []).slice(0, 2);
  return '<div class="product-card" data-pid="' + p.id + '">' +
    '<div class="img-wrap"><img src="' + escHtml(p.images[0] || "") + '" alt="' + escHtml(p.name) + '" loading="lazy" />' +
    (tags.length ? '<div class="tag-list">' + tags.map((t) => '<span class="tag ' + tagClass(t) + '">' + escHtml(t) + '</span>').join("") + '</div>' : '') +
    '</div><div class="info">' +
    '<div class="name">' + escHtml(p.name) + '</div>' +
    '<div class="price-row"><span class="price">' + Number(p.price).toFixed(0) + '积分</span>' +
    (p.originalPrice > p.price ? '<span class="original-price">原需 ' + Number(p.originalPrice).toFixed(0) + '积分</span>' : '') + '</div>' +
    '<div class="sales">已售 ' + (p.sales || 0) + ' 件</div>' +
    '</div></div>';
}

function bindProductCards(container) {
  container.querySelectorAll(".product-card").forEach((card) => {
    card.addEventListener("click", () => showProductDetail(card.dataset.pid));
  });
}

/* ===== Product Detail ===== */
async function showProductDetail(pid) {
  showModal("商品详情", '<div class="loading">加载中...</div>');
  try {
    const p = await fetch("/api/products/" + pid).then((r) => r.json());
    const stars = (r) => "★".repeat(r) + "☆".repeat(5 - r);

    document.getElementById("modalBody").innerHTML =
      '<div class="product-detail">' +
      '<div class="pd-left"><img src="' + escHtml(p.images[0] || "") + '" alt="' + escHtml(p.name) + '" /></div>' +
      '<div class="pd-right">' +
      '<div class="pd-name">' + escHtml(p.name) + '</div>' +
      '<div class="pd-desc">' + escHtml(p.description) + '</div>' +
      '<div class="pd-price-box"><span class="pd-price">' + Number(p.price).toFixed(0) + ' 积分</span>' +
      (p.originalPrice > p.price ? '<span class="pd-original">原需 ' + Number(p.originalPrice).toFixed(0) + ' 积分</span>' : '') + '</div>' +
      '<div class="pd-meta"><span>分类: ' + escHtml((p.category || {}).name || "-") + '</span><span>库存: ' + p.stock + '</span><span>销量: ' + p.sales + '</span></div>' +
      '<div class="pd-qty"><span>数量</span><div class="qty-control"><button id="pdMinus">-</button><input type="number" id="pdQty" value="1" min="1" max="' + p.stock + '" /><button id="pdPlus">+</button></div></div>' +
      '<div class="pd-actions">' +
      '<button class="btn primary" id="pdAddCart">加入购物车</button>' +
      '<button class="btn outline-primary" id="pdBuyNow">立即兑换</button>' +
      '</div></div></div>' +

      '<div class="pd-reviews"><h4>用户评价（' + (p.reviews || []).length + '）</h4>' +
      (p.reviews && p.reviews.length ?
        p.reviews.map((r) =>
          '<div class="review-item"><div class="review-header"><span class="review-user">' + escHtml(r.userName) + '</span>' +
          '<span class="review-stars">' + stars(r.rating) + '</span></div>' +
          '<div class="review-content">' + escHtml(r.content) + '</div>' +
          '<div class="review-date">' + new Date(r.createdAt).toLocaleDateString("zh-CN") + '</div></div>'
        ).join("") :
        '<div style="color:var(--muted);padding:12px 0;">暂无评价</div>'
      ) + '</div>';

    // Qty controls
    const qtyInput = document.getElementById("pdQty");
    document.getElementById("pdMinus").addEventListener("click", () => { qtyInput.value = Math.max(1, Number(qtyInput.value) - 1); });
    document.getElementById("pdPlus").addEventListener("click", () => { qtyInput.value = Math.min(p.stock, Number(qtyInput.value) + 1); });

    // Add to cart
    document.getElementById("pdAddCart").addEventListener("click", async () => {
      if (!isLoggedIn()) { window.location.href = "/login"; return; }
      try {
        const cart = await request("/api/cart/add", { method: "POST", body: JSON.stringify({ productId: p.id, quantity: Number(qtyInput.value) || 1 }) });
        updateCartBadge(cart.length);
        showToast("已加入购物车");
      } catch (err) { showToast(err.message); }
    });

    // Buy now
    document.getElementById("pdBuyNow").addEventListener("click", async () => {
      if (!isLoggedIn()) { window.location.href = "/login"; return; }
      try {
        const cart = await request("/api/cart/add", { method: "POST", body: JSON.stringify({ productId: p.id, quantity: Number(qtyInput.value) || 1 }) });
        updateCartBadge(cart.length);
        hideModal();
        location.hash = "#cart";
      } catch (err) { showToast(err.message); }
    });
  } catch (err) { document.getElementById("modalBody").innerHTML = '<div class="empty-state">加载失败</div>'; }
}

/* ===== Cart Page ===== */
async function renderCart() {
  const main = document.getElementById("mainContent");
  main.innerHTML = '<div class="loading">加载中...</div>';
  try {
    const [cart, addresses] = await Promise.all([request("/api/cart"), request("/api/addresses")]);
    updateCartBadge(cart.length);

    if (!cart.length) {
      main.innerHTML = '<div class="empty-state"><div class="empty-icon">🛒</div><h3>购物车是空的</h3><p>快去挑选心仪的商品吧</p><a href="#shop" class="btn primary">去逛逛</a></div>';
      return;
    }

    let total = 0;
    const rows = cart.map((item) => {
      const p = item.product;
      const line = p.price * item.quantity;
      total += line;
      return '<div class="cart-row">' +
        '<img src="' + escHtml(p.image) + '" class="thumb" />' +
        '<div class="item-name">' + escHtml(p.name) + '</div>' +
        '<div class="item-price">' + formatPrice(p.price) + '</div>' +
        '<div><div class="qty-control"><button class="cart-minus" data-pid="' + item.productId + '">-</button>' +
        '<input type="number" value="' + item.quantity + '" min="1" class="cart-qty" data-pid="' + item.productId + '" />' +
        '<button class="cart-plus" data-pid="' + item.productId + '">+</button></div></div>' +
        '<div class="line-total">' + formatPrice(line) + '</div>' +
        '<button class="btn ghost cart-remove" data-pid="' + item.productId + '">删除</button>' +
        '</div>';
    }).join("");

    const addrOptions = addresses.map((a) =>
      '<option value="' + a.id + '"' + (a.isDefault ? " selected" : "") + '>' + escHtml(a.name) + ' ' + a.phone + ' - ' + escHtml(a.province + a.city + a.detail) + '</option>'
    ).join("");

    const defaultAddr = addresses.find((a) => a.isDefault) || addresses[0];

    main.innerHTML =
      '<div class="section"><div class="section-header"><h2>我的购物车</h2><span class="more">共 ' + cart.length + ' 件商品</span></div></div>' +
      '<div class="cart-page">' +
      '<div class="cart-header-row"><div></div><div>商品信息</div><div>单价</div><div>数量</div><div>小计</div><div>操作</div></div>' +
      rows +
      '<div class="cart-address-section" style="margin:16px 0;padding:16px;border:1px solid var(--border);border-radius:var(--radius);background:#fafafa;">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">' +
      '<h3 style="margin:0;font-size:15px;">📍 收货地址</h3>' +
      '<button class="btn sm outline-primary" id="cartAddAddrBtn">+ 新增地址</button>' +
      '</div>' +
      (addresses.length ?
        '<select id="checkoutAddr" style="width:100%;border:1px solid var(--border);border-radius:var(--radius);padding:10px 12px;font-size:14px;">' +
        addrOptions + '</select>' +
        '<div id="selectedAddrDetail" style="margin-top:8px;color:var(--muted);font-size:13px;">' +
        (defaultAddr ? escHtml(defaultAddr.name + ' ' + defaultAddr.phone + ' - ' + defaultAddr.province + defaultAddr.city + (defaultAddr.district || '') + ' ' + defaultAddr.detail) : '') +
        '</div>' :
        '<div style="color:#e74c3c;padding:8px 0;">⚠️ 您还没有收货地址，请先添加收货地址</div>'
      ) +
      '</div>' +
      '<div class="cart-footer">' +
      '<div class="total-label">所需积分：<span class="total-amount">' + total.toFixed(0) + ' 积分</span></div>' +
      '<button class="btn primary' + (!addresses.length ? ' disabled' : '') + '" id="checkoutBtn" style="padding:12px 40px;font-size:16px;"' + (!addresses.length ? ' disabled' : '') + '>提交订单</button>' +
      '</div></div>';

    // Quantity +/-
    main.querySelectorAll(".cart-minus").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = cart.find((i) => i.productId === btn.dataset.pid);
        if (!item) return;
        try { await request("/api/cart/update", { method: "POST", body: JSON.stringify({ productId: btn.dataset.pid, quantity: item.quantity - 1 }) }); renderCart(); } catch (e) { showToast(e.message); }
      });
    });
    main.querySelectorAll(".cart-plus").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = cart.find((i) => i.productId === btn.dataset.pid);
        if (!item) return;
        try { await request("/api/cart/update", { method: "POST", body: JSON.stringify({ productId: btn.dataset.pid, quantity: item.quantity + 1 }) }); renderCart(); } catch (e) { showToast(e.message); }
      });
    });
    main.querySelectorAll(".cart-qty").forEach((input) => {
      input.addEventListener("change", async () => {
        try { await request("/api/cart/update", { method: "POST", body: JSON.stringify({ productId: input.dataset.pid, quantity: Number(input.value) || 1 }) }); renderCart(); } catch (e) { showToast(e.message); }
      });
    });
    main.querySelectorAll(".cart-remove").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try { await request("/api/cart/remove", { method: "POST", body: JSON.stringify({ productId: btn.dataset.pid }) }); showToast("已移除"); renderCart(); } catch (e) { showToast(e.message); }
      });
    });

    // Checkout
    document.getElementById("checkoutBtn").addEventListener("click", async () => {
      const addrSelect = document.getElementById("checkoutAddr");
      if (!addrSelect || !addrSelect.value) {
        showToast("请先选择收货地址");
        return;
      }
      const addrId = addrSelect.value;
      try {
        const order = await request("/api/orders/checkout", { method: "POST", body: JSON.stringify({ addressId: addrId }) });
        showToast("订单已提交！");
        location.hash = "#orders";
      } catch (err) { showToast(err.message); }
    });

    // Add address from cart page
    document.getElementById("cartAddAddrBtn").addEventListener("click", () => {
      showAddressForm(null, function() { renderCart(); });
    });
  } catch (err) { main.innerHTML = '<div class="empty-state"><div class="empty-icon">😵</div><h3>加载失败</h3></div>'; }
}

/* ===== Orders Page ===== */
async function renderOrders(filterStatus) {
  const main = document.getElementById("mainContent");
  main.innerHTML = '<div class="loading">加载中...</div>';
  try {
    const orders = await request("/api/orders");
    const tabs = ["全部", "待兑换", "待发货", "已发货", "已完成", "已取消"];
    const filtered = filterStatus && filterStatus !== "全部" ? orders.filter((o) => o.status === filterStatus) : orders;

    main.innerHTML =
      '<div class="section"><div class="section-header"><h2>我的订单</h2></div>' +
      '<div class="order-tabs">' + tabs.map((t) => '<div class="order-tab' + ((!filterStatus && t === "全部") || filterStatus === t ? " active" : "") + '" data-status="' + t + '">' + t + '</div>').join("") + '</div>' +
      (filtered.length ?
        filtered.map((o) =>
          '<div class="order-card"><div class="order-card-header"><span class="order-no">订单号: ' + o.orderNo + '</span>' +
          '<span class="status ' + getStatusClass(o.status) + '">' + o.status + '</span></div>' +
          '<div class="order-card-body">' +
          o.items.map((item) =>
            '<div class="order-item"><img src="' + escHtml(item.productImage || "") + '" class="thumb" />' +
            '<div class="item-info"><div class="item-name">' + escHtml(item.productName) + '</div>' +
            '<div class="item-meta">' + formatPrice(item.price) + ' × ' + item.quantity + '</div></div>' +
            '<div class="item-amount">' + formatPrice(item.lineAmount) + '</div></div>'
          ).join("") +
          '</div>' +
          '<div class="order-card-footer">' +
          '<div class="order-total">收货地址: <span style="color:var(--muted);font-size:13px;">' + escHtml(o.address || "-") + '</span></div>' +
          '<div style="display:flex;align-items:center;gap:12px;">' +
          '<span class="order-total">合计: <strong>' + formatPrice(o.totalAmount) + '</strong></span>' +
          '<div class="order-actions">' +
          ((o.status === "待兑换" || o.status === "待付款") ? '<button class="btn sm primary pay-btn" data-oid="' + o.id + '">立即兑换</button><button class="btn sm cancel-btn" data-oid="' + o.id + '">取消订单</button>' : '') +
          (o.status === "已发货" ? '<button class="btn sm primary confirm-btn" data-oid="' + o.id + '">确认收货</button>' : '') +
          (o.status === "已完成" ? '<button class="btn sm outline-primary review-btn" data-oid="' + o.id + '">去评价</button>' : '') +
          '</div></div>' +
          '</div></div>'
        ).join("") :
        '<div class="empty-state"><div class="empty-icon">📦</div><h3>暂无订单</h3><p>快去选购心仪商品吧</p></div>'
      ) + '</div>';

    // Tab click
    main.querySelectorAll(".order-tab").forEach((tab) => {
      tab.addEventListener("click", () => renderOrders(tab.dataset.status));
    });

    // Pay
    main.querySelectorAll(".pay-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try { await request("/api/orders/pay", { method: "POST", body: JSON.stringify({ orderId: btn.dataset.oid }) }); showToast("兑换成功！"); renderOrders(filterStatus); } catch (e) { showToast(e.message); }
      });
    });

    // Cancel
    main.querySelectorAll(".cancel-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("确定取消该订单？")) return;
        try { await request("/api/orders/cancel", { method: "POST", body: JSON.stringify({ orderId: btn.dataset.oid }) }); showToast("订单已取消"); renderOrders(filterStatus); } catch (e) { showToast(e.message); }
      });
    });

    // Confirm
    main.querySelectorAll(".confirm-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("确认已收到商品？")) return;
        try { await request("/api/orders/confirm", { method: "POST", body: JSON.stringify({ orderId: btn.dataset.oid }) }); showToast("已确认收货"); renderOrders(filterStatus); } catch (e) { showToast(e.message); }
      });
    });

    // Review
    main.querySelectorAll(".review-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const order = orders.find((o) => o.id === btn.dataset.oid);
        if (!order) return;
        showReviewForm(order);
      });
    });
  } catch (err) { main.innerHTML = '<div class="empty-state"><div class="empty-icon">😵</div><h3>加载失败</h3></div>'; }
}

function showReviewForm(order) {
  const itemsHtml = order.items.map((item) =>
    '<div style="margin-bottom:16px;padding:12px;border:1px solid var(--border);border-radius:var(--radius);">' +
    '<div style="font-weight:600;margin-bottom:8px;">' + escHtml(item.productName) + '</div>' +
    '<label>评分<select class="review-rating" data-pid="' + item.productId + '" style="margin-left:8px;padding:4px 8px;border:1px solid var(--border);border-radius:4px;">' +
    '<option value="5">★★★★★ 非常满意</option><option value="4">★★★★☆ 满意</option><option value="3">★★★☆☆ 一般</option><option value="2">★★☆☆☆ 不满意</option><option value="1">★☆☆☆☆ 非常不满意</option></select></label>' +
    '<textarea class="review-content" data-pid="' + item.productId + '" placeholder="写下你的使用感受..." style="width:100%;margin-top:8px;border:1px solid var(--border);border-radius:var(--radius);padding:8px;font-family:inherit;min-height:60px;resize:vertical;"></textarea>' +
    '</div>'
  ).join("");

  showModal("评价商品", itemsHtml + '<div style="text-align:right;margin-top:12px;"><button class="btn primary" id="submitReviewBtn">提交评价</button></div>');

  document.getElementById("submitReviewBtn").addEventListener("click", async () => {
    try {
      for (const item of order.items) {
        const rating = document.querySelector('.review-rating[data-pid="' + item.productId + '"]').value;
        const content = document.querySelector('.review-content[data-pid="' + item.productId + '"]').value;
        await request("/api/reviews", { method: "POST", body: JSON.stringify({ productId: item.productId, orderId: order.id, rating: Number(rating), content }) });
      }
      hideModal();
      showToast("评价成功！");
      renderOrders("已完成");
    } catch (err) { showToast(err.message); }
  });
}

/* ===== Addresses Page ===== */
async function renderAddresses() {
  const main = document.getElementById("mainContent");
  main.innerHTML = '<div class="loading">加载中...</div>';
  try {
    const addresses = await request("/api/addresses");
    main.innerHTML =
      '<div class="section"><div class="section-header"><h2>收货地址</h2><button class="btn primary sm" id="addAddrBtn">+ 新增地址</button></div>' +
      (addresses.length ?
        '<div class="address-list">' + addresses.map((a) =>
          '<div class="address-card' + (a.isDefault ? " is-default" : "") + '">' +
          (a.isDefault ? '<span class="default-tag">默认</span>' : '') +
          '<div class="addr-name">' + escHtml(a.name) + '</div>' +
          '<div class="addr-phone">' + a.phone + '</div>' +
          '<div class="addr-detail">' + escHtml(a.province + a.city + (a.district || "") + " " + a.detail) + '</div>' +
          '<div class="addr-actions">' +
          '<button class="btn sm edit-addr" data-id="' + a.id + '">编辑</button>' +
          (!a.isDefault ? '<button class="btn sm set-default-addr" data-id="' + a.id + '">设为默认</button>' : '') +
          '<button class="btn sm danger delete-addr" data-id="' + a.id + '">删除</button>' +
          '</div></div>'
        ).join("") + '</div>' :
        '<div class="empty-state"><div class="empty-icon">📍</div><h3>暂无收货地址</h3><p>请添加一个收货地址</p></div>'
      ) + '</div>';

    document.getElementById("addAddrBtn").addEventListener("click", () => showAddressForm());
    main.querySelectorAll(".edit-addr").forEach((btn) => {
      btn.addEventListener("click", () => { const a = addresses.find((x) => x.id === btn.dataset.id); if (a) showAddressForm(a); });
    });
    main.querySelectorAll(".set-default-addr").forEach((btn) => {
      btn.addEventListener("click", async () => { try { await request("/api/addresses/" + btn.dataset.id, { method: "PUT", body: JSON.stringify({ isDefault: true }) }); renderAddresses(); } catch (e) { showToast(e.message); } });
    });
    main.querySelectorAll(".delete-addr").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("确定删除该地址？")) return;
        try { await request("/api/addresses/" + btn.dataset.id, { method: "DELETE" }); showToast("已删除"); renderAddresses(); } catch (e) { showToast(e.message); }
      });
    });
  } catch (err) { main.innerHTML = '<div class="empty-state">加载失败</div>'; }
}

function showAddressForm(addr, onSave) {
  const isEdit = !!addr;
  showModal(isEdit ? "编辑地址" : "新增地址",
    '<form id="addrForm" class="modal-form">' +
    '<label>收件人<input id="af_name" value="' + (addr ? escHtml(addr.name) : "") + '" required /></label>' +
    '<label>手机号<input id="af_phone" value="' + (addr ? addr.phone : "") + '" required /></label>' +
    '<label>省/市<input id="af_province" value="' + (addr ? escHtml(addr.province) : "") + '" placeholder="如: 上海市" required /></label>' +
    '<label>区/县<input id="af_city" value="' + (addr ? escHtml(addr.city) : "") + '" placeholder="如: 浦东新区" required /></label>' +
    '<label>详细地址<input id="af_detail" value="' + (addr ? escHtml(addr.detail) : "") + '" required /></label>' +
    '<label style="flex-direction:row;align-items:center;gap:8px;"><input type="checkbox" id="af_default" ' + (addr && addr.isDefault ? "checked" : "") + ' /> 设为默认地址</label>' +
    '<div class="modal-actions"><button type="button" class="btn" onclick="hideModal()">取消</button><button type="submit" class="btn primary">保存</button></div></form>'
  );
  document.getElementById("addrForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      name: document.getElementById("af_name").value.trim(),
      phone: document.getElementById("af_phone").value.trim(),
      province: document.getElementById("af_province").value.trim(),
      city: document.getElementById("af_city").value.trim(),
      detail: document.getElementById("af_detail").value.trim(),
      isDefault: document.getElementById("af_default").checked
    };
    try {
      if (isEdit) await request("/api/addresses/" + addr.id, { method: "PUT", body: JSON.stringify(payload) });
      else await request("/api/addresses", { method: "POST", body: JSON.stringify(payload) });
      hideModal(); showToast("保存成功");
      if (onSave) onSave();
      else renderAddresses();
    } catch (err) { showToast(err.message); }
  });
}

/* ===== Profile Page ===== */
async function renderProfile() {
  const main = document.getElementById("mainContent");
  main.innerHTML = '<div class="loading">加载中...</div>';
  try {
    const me = await request("/api/me");
    main.innerHTML =
      '<div class="section"><div class="section-header"><h2>个人中心</h2></div></div>' +

      '<div class="profile-section"><h3>基本信息</h3>' +
      '<div class="profile-grid">' +
      '<div class="profile-item"><div class="label">用户名</div><div class="value">' + escHtml(me.username) + '</div></div>' +
      '<div class="profile-item"><div class="label">昵称</div><div class="value">' + escHtml(me.name) + '</div></div>' +
      '<div class="profile-item"><div class="label">手机</div><div class="value">' + (me.phone || "未设置") + '</div></div>' +
      '<div class="profile-item"><div class="label">邮箱</div><div class="value">' + (me.email || "未设置") + '</div></div>' +
      '</div></div>' +

      '<div class="profile-section"><h3>修改密码</h3>' +
      '<form id="pwForm" class="profile-form">' +
      '<label>原密码<input type="password" id="pw_old" required /></label>' +
      '<label>新密码<input type="password" id="pw_new" required minlength="6" placeholder="至少6位" /></label>' +
      '<button type="submit" class="btn primary">修改密码</button></form></div>' +

      '<div class="profile-section"><h3>快捷入口</h3>' +
      '<div style="display:flex;gap:12px;flex-wrap:wrap;">' +
      '<a href="#orders" class="btn outline-primary">📦 我的订单</a>' +
      '<a href="#addresses" class="btn outline-primary">📍 收货地址</a>' +
      '<a href="#cart" class="btn outline-primary">🛒 购物车</a>' +
      '</div></div>';

    document.getElementById("pwForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await request("/api/change-password", { method: "POST", body: JSON.stringify({
          oldPassword: document.getElementById("pw_old").value,
          newPassword: document.getElementById("pw_new").value
        }) });
        showToast("密码修改成功");
        document.getElementById("pwForm").reset();
      } catch (err) { showToast(err.message); }
    });
  } catch (err) { main.innerHTML = '<div class="empty-state">加载失败</div>'; }
}

/* ===== Start ===== */
init();