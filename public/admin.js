/* ===== Admin Portal ===== */
const TOKEN_KEY = "shop_token";
const USER_KEY = "shop_user";

function requireLogin() {
  const token = localStorage.getItem(TOKEN_KEY);
  let user = {};
  try { user = JSON.parse(localStorage.getItem(USER_KEY) || "{}"); } catch {}
  if (!token || user.role !== "admin") { location.href = "/login"; return null; }
  return { token, user };
}

async function request(url, opts = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    ...opts
  });
  if (res.status === 401) { localStorage.clear(); location.href = "/login"; return; }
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

function escHtml(s) { const d = document.createElement("div"); d.textContent = s || ""; return d.innerHTML; }
function formatPrice(p) { return Number(p).toFixed(0) + " 积分"; }

/* ===== Dashboard ===== */
async function renderDashboard() {
  const main = document.getElementById("main");
  main.innerHTML = '<div class="loading">加载中...</div>';
  try {
    const d = await request("/api/admin/dashboard");
    main.innerHTML =
      '<div class="section-header" style="margin-bottom:20px;"><h2 style="padding-left:12px;position:relative;"><span style="position:absolute;left:0;top:4px;bottom:4px;width:3px;background:var(--primary);border-radius:2px;"></span>数据概览</h2></div>' +
      '<div class="dash-grid">' +
      '<div class="dash-card accent"><div class="dc-label">今日订单</div><div class="dc-value">' + d.todayOrders + '</div></div>' +
      '<div class="dash-card"><div class="dc-label">总订单数</div><div class="dc-value">' + d.totalOrders + '</div></div>' +
      '<div class="dash-card accent"><div class="dc-label">累计兑换积分</div><div class="dc-value">' + formatPrice(d.totalRevenue) + '</div></div>' +
      '<div class="dash-card"><div class="dc-label">待发货</div><div class="dc-value">' + d.pendingOrders + '</div></div>' +
      '<div class="dash-card"><div class="dc-label">注册用户</div><div class="dc-value">' + d.totalUsers + '</div></div>' +
      '<div class="dash-card"><div class="dc-label">在售商品</div><div class="dc-value">' + d.onSaleProducts + '</div></div>' +
      '</div>' +
      '<div style="margin-top:24px;"><h3 style="margin-bottom:12px;">低库存预警</h3>' +
      (d.lowStockProducts.length ?
        '<table class="data-table"><thead><tr><th>商品名称</th><th>剩余库存</th></tr></thead><tbody>' +
        d.lowStockProducts.map((p) => '<tr><td>' + escHtml(p.name) + '</td><td><span class="status pending">' + p.stock + '</span></td></tr>').join("") +
        '</tbody></table>' :
        '<div class="empty-state" style="padding:24px;"><p>暂无低库存预警 👍</p></div>'
      ) + '</div>';
  } catch (e) { main.innerHTML = '<div class="empty-state">加载失败</div>'; showToast(e.message); }
}

/* ===== Products Management ===== */
async function renderProducts() {
  const main = document.getElementById("main");
  main.innerHTML = '<div class="loading">加载中...</div>';
  try {
    const list = await request("/api/admin/products");
    main.innerHTML =
      '<div class="section-header" style="margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;">' +
      '<h2 style="padding-left:12px;position:relative;"><span style="position:absolute;left:0;top:4px;bottom:4px;width:3px;background:var(--primary);border-radius:2px;"></span>商品管理</h2>' +
      '<button class="btn primary sm" id="addProductBtn">+ 添加商品</button></div>' +
      (list.length ?
        '<table class="data-table"><thead><tr><th>图片</th><th>名称</th><th>分类</th><th>售价</th><th>库存</th><th>销量</th><th>状态</th><th>操作</th></tr></thead><tbody>' +
        list.map((p) =>
          '<tr><td><img src="' + escHtml((p.images || [])[0] || "") + '" class="thumb" /></td>' +
          '<td>' + escHtml(p.name) + '</td>' +
          '<td>' + escHtml((p.category || {}).name || "-") + '</td>' +
          '<td>' + formatPrice(p.price) + '</td>' +
          '<td>' + p.stock + '</td>' +
          '<td>' + p.sales + '</td>' +
          '<td><span class="status ' + (p.status === "on_sale" ? "done" : "cancelled") + '">' + (p.status === "on_sale" ? "在售" : "已下架") + '</span></td>' +
          '<td class="action-cell">' +
          '<button class="btn sm edit-product" data-id="' + p.id + '">编辑</button>' +
          (p.status === "on_sale" ? '<button class="btn sm danger delete-product" data-id="' + p.id + '" data-name="' + escHtml(p.name) + '">下架</button>' : '') +
          '</td></tr>'
        ).join("") +
        '</tbody></table>' :
        '<div class="empty-state"><p>暂无商品</p></div>'
      );

    document.getElementById("addProductBtn").addEventListener("click", () => showProductForm());
    main.querySelectorAll(".edit-product").forEach((btn) => {
      btn.addEventListener("click", () => { const p = list.find((x) => x.id === btn.dataset.id); if (p) showProductForm(p); });
    });
    main.querySelectorAll(".delete-product").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("确定下架 " + btn.dataset.name + " ？")) return;
        try { await request("/api/admin/products/" + btn.dataset.id, { method: "DELETE" }); showToast("已下架"); renderProducts(); } catch (e) { showToast(e.message); }
      });
    });
  } catch (e) { showToast(e.message); }
}

async function showProductForm(p) {
  let cats = [];
  try { cats = await request("/api/admin/categories"); } catch {}
  const isEdit = !!p;
  const d = p || { name: "", categoryId: cats[0]?.id || "", price: 0, originalPrice: 0, stock: 0, description: "", images: [""], status: "on_sale", tags: [] };

  showModal(isEdit ? "编辑商品" : "添加商品",
    '<form id="prodForm" class="modal-form">' +
    '<label>商品名称<input name="name" value="' + escHtml(d.name) + '" required /></label>' +
    '<label>分类<select name="categoryId">' + cats.map((c) => '<option value="' + c.id + '"' + (c.id === d.categoryId ? " selected" : "") + '>' + escHtml(c.name) + '</option>').join("") + '</select></label>' +
    '<label>所需积分<input name="price" type="number" step="1" min="0" value="' + d.price + '" required /></label>' +
    '<label>原所需积分<input name="originalPrice" type="number" step="1" min="0" value="' + (d.originalPrice || d.price) + '" /></label>' +
    '<label>库存<input name="stock" type="number" min="0" value="' + d.stock + '" required /></label>' +
    '<label>图片URL<input name="image" value="' + escHtml((d.images || [])[0] || "") + '" /></label>' +
    '<label>描述<textarea name="description">' + escHtml(d.description) + '</textarea></label>' +
    '<label>标签 (逗号分隔)<input name="tags" value="' + (d.tags || []).join(",") + '" /></label>' +
    '<label>状态<select name="status"><option value="on_sale"' + (d.status === "on_sale" ? " selected" : "") + '>在售</option><option value="off_sale"' + (d.status === "off_sale" ? " selected" : "") + '>下架</option></select></label>' +
    '<div class="modal-actions"><button type="button" class="btn" onclick="hideModal()">取消</button><button type="submit" class="btn primary">' + (isEdit ? "保存" : "添加") + '</button></div></form>'
  );

  document.getElementById("prodForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const body = Object.fromEntries(fd);
    body.price = Number(body.price);
    body.originalPrice = Number(body.originalPrice) || body.price;
    body.stock = Number(body.stock);
    body.tags = body.tags ? body.tags.split(",").map((t) => t.trim()).filter(Boolean) : [];
    try {
      if (isEdit) await request("/api/admin/products/" + p.id, { method: "PUT", body: JSON.stringify(body) });
      else await request("/api/admin/products", { method: "POST", body: JSON.stringify(body) });
      hideModal(); showToast(isEdit ? "已保存" : "已添加"); renderProducts();
    } catch (e) { showToast(e.message); }
  });
}

/* ===== Orders Management ===== */
async function renderOrders() {
  const main = document.getElementById("main");
  main.innerHTML = '<div class="loading">加载中...</div>';
  try {
    const list = await request("/api/admin/orders");
    main.innerHTML =
      '<div class="section-header" style="margin-bottom:16px;"><h2 style="padding-left:12px;position:relative;"><span style="position:absolute;left:0;top:4px;bottom:4px;width:3px;background:var(--primary);border-radius:2px;"></span>订单管理</h2></div>' +
      (list.length ?
        '<table class="data-table"><thead><tr><th>订单号</th><th>用户</th><th>积分</th><th>状态</th><th>下单时间</th><th>操作</th></tr></thead><tbody>' +
        list.map((o) => {
          const statusCls = o.status === "已完成" ? "done" : (o.status === "待兑换" || o.status === "待付款") ? "pending" : o.status === "待发货" ? "paid" : o.status === "已发货" ? "shipped" : "cancelled";
          const next = o.status === "待发货" ? "已发货" : o.status === "已发货" ? "已完成" : null;
          return '<tr><td>' + o.orderNo + '</td><td>' + escHtml(o.userName) + '</td><td>' + formatPrice(o.totalAmount) + '</td>' +
            '<td><span class="status ' + statusCls + '">' + o.status + '</span></td>' +
            '<td>' + new Date(o.createdAt).toLocaleString("zh-CN") + '</td>' +
            '<td class="action-cell">' +
            (next ? '<button class="btn sm primary update-status" data-id="' + o.id + '" data-status="' + next + '">' + (next === "已发货" ? "发货" : "完成") + '</button>' : '<span style="color:var(--muted);">-</span>') +
            '</td></tr>';
        }).join("") +
        '</tbody></table>' :
        '<div class="empty-state"><p>暂无订单</p></div>'
      );

    main.querySelectorAll(".update-status").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await request("/api/admin/orders/" + btn.dataset.id, { method: "PATCH", body: JSON.stringify({ status: btn.dataset.status }) });
          showToast("订单状态已更新"); renderOrders();
        } catch (e) { showToast(e.message); }
      });
    });
  } catch (e) { showToast(e.message); }
}

/* ===== Users Management ===== */
async function renderUsers() {
  const main = document.getElementById("main");
  main.innerHTML = '<div class="loading">加载中...</div>';
  try {
    const list = await request("/api/admin/users");
    main.innerHTML =
      '<div class="section-header" style="margin-bottom:16px;"><h2 style="padding-left:12px;position:relative;"><span style="position:absolute;left:0;top:4px;bottom:4px;width:3px;background:var(--primary);border-radius:2px;"></span>用户管理</h2></div>' +
      (list.length ?
        '<table class="data-table"><thead><tr><th>用户名</th><th>昵称</th><th>手机</th><th>邮箱</th><th>订单数</th><th>累计消耗积分</th><th>注册时间</th></tr></thead><tbody>' +
        list.map((u) =>
          '<tr><td>' + escHtml(u.username) + '</td><td>' + escHtml(u.name) + '</td><td>' + (u.phone || "-") + '</td><td>' + (u.email || "-") + '</td>' +
          '<td>' + u.orderCount + '</td><td>' + formatPrice(u.totalSpent) + '</td>' +
          '<td>' + new Date(u.createdAt).toLocaleDateString("zh-CN") + '</td></tr>'
        ).join("") +
        '</tbody></table>' :
        '<div class="empty-state"><p>暂无注册用户</p></div>'
      );
  } catch (e) { showToast(e.message); }
}

/* ===== Navigation & Init ===== */
const routes = {
  "#dashboard": renderDashboard,
  "#products": renderProducts,
  "#orders": renderOrders,
  "#users": renderUsers
};

function navigate() {
  const hash = location.hash || "#dashboard";
  document.querySelectorAll(".nav-link").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === hash));
  const fn = routes[hash];
  if (fn) fn(); else renderDashboard();
}

function init() {
  const auth = requireLogin();
  if (!auth) return;
  document.getElementById("adminName").textContent = auth.user.name || "管理员";
  document.getElementById("logoutBtn").addEventListener("click", async () => {
    try { await request("/api/logout", { method: "POST" }); } catch {}
    localStorage.clear(); location.href = "/login";
  });
  document.getElementById("modalOverlay").addEventListener("click", (e) => { if (e.target === e.currentTarget) hideModal(); });
  window.addEventListener("hashchange", navigate);
  navigate();
}

init();