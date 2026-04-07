const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const PORT = process.env.PORT || 80;
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_FILE = path.join(__dirname, "data", "store.json");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

/* ===== Helpers ===== */
function readStore() {
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}
function writeStore(store) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2));
}
function sendJson(res, code, data) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}
function sendFile(res, filePath) {
  const ext = path.extname(filePath);
  fs.readFile(filePath, (err, data) => {
    if (err) { sendJson(res, 404, { message: "Not found" }); return; }
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(data);
  });
}
function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) { reject(new Error("Body too large")); req.destroy(); }
    });
    req.on("end", () => {
      if (!raw) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); } catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}
function hashPassword(pw) {
  return crypto.createHash("sha256").update(pw).digest("hex");
}
function generateToken() {
  return crypto.randomBytes(32).toString("hex");
}
function generateId(prefix, arr) {
  return prefix + String(arr.length + 1).padStart(6, "0");
}
function generateOrderNo() {
  const d = new Date();
  const ds = d.getFullYear().toString() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
  return "DD" + ds + String(Math.floor(Math.random() * 100000)).padStart(5, "0");
}
function authenticate(req, store) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) return null;
  const session = store.sessions.find((s) => s.token === auth.slice(7));
  if (!session) return null;
  return store.users.find((u) => u.id === session.userId) || null;
}

/* ===== Enrich ===== */
function enrichProduct(store, p) {
  return { ...p, category: store.categories.find((c) => c.id === p.categoryId) || null };
}
function enrichCartItems(store, items) {
  return (items || []).map((ci) => {
    const p = store.products.find((pp) => pp.id === ci.productId);
    return p ? { ...ci, product: { id: p.id, name: p.name, price: p.price, originalPrice: p.originalPrice, image: p.images[0] || "", stock: p.stock, status: p.status } } : null;
  }).filter(Boolean);
}
function enrichOrder(store, o) {
  const user = store.users.find((u) => u.id === o.userId);
  return { ...o, userName: user ? user.name : "未知用户" };
}

/* ===== API Router ===== */
async function handleApi(req, res, url) {
  const store = readStore();
  const params = url.searchParams;

  /* --- Auth: Login --- */
  if (req.method === "POST" && url.pathname === "/api/login") {
    const body = await parseBody(req);
    if (!body.username || !body.password) { sendJson(res, 400, { message: "请输入用户名和密码" }); return true; }
    const user = store.users.find((u) => u.username === body.username);
    if (!user || hashPassword(body.password) !== user.passwordHash) {
      sendJson(res, 401, { message: "用户名或密码错误" }); return true;
    }
    store.sessions = store.sessions.filter((s) => s.userId !== user.id);
    const token = generateToken();
    store.sessions.push({ token, userId: user.id, createdAt: new Date().toISOString() });
    writeStore(store);
    sendJson(res, 200, { token, user: { id: user.id, username: user.username, role: user.role, name: user.name, avatar: user.avatar } });
    return true;
  }

  /* --- Auth: Register --- */
  if (req.method === "POST" && url.pathname === "/api/register") {
    const body = await parseBody(req);
    if (!body.username || !body.password || !body.name) { sendJson(res, 400, { message: "请填写完整信息" }); return true; }
    if (body.username.length < 3) { sendJson(res, 400, { message: "用户名至少3个字符" }); return true; }
    if (body.password.length < 6) { sendJson(res, 400, { message: "密码至少6位" }); return true; }
    if (store.users.some((u) => u.username === body.username)) { sendJson(res, 400, { message: "用户名已存在" }); return true; }
    const userId = generateId("U", store.users);
    const user = {
      id: userId, username: body.username, passwordHash: hashPassword(body.password),
      role: "user", name: body.name, phone: body.phone || "", email: body.email || "",
      avatar: "", createdAt: new Date().toISOString()
    };
    store.users.push(user);
    const token = generateToken();
    store.sessions.push({ token, userId, createdAt: new Date().toISOString() });
    writeStore(store);
    sendJson(res, 201, { token, user: { id: userId, username: user.username, role: "user", name: user.name, avatar: "" } });
    return true;
  }

  /* --- Public: Products list --- */
  if (req.method === "GET" && url.pathname === "/api/products") {
    let products = store.products.filter((p) => p.status === "on_sale");
    const categoryId = params.get("categoryId");
    const keyword = params.get("keyword");
    const sort = params.get("sort");
    if (categoryId) products = products.filter((p) => p.categoryId === categoryId);
    if (keyword) {
      const kw = keyword.toLowerCase();
      products = products.filter((p) => p.name.toLowerCase().includes(kw) || (p.description || "").toLowerCase().includes(kw) || (p.tags || []).some((t) => t.toLowerCase().includes(kw)));
    }
    if (sort === "price_asc") products.sort((a, b) => a.price - b.price);
    else if (sort === "price_desc") products.sort((a, b) => b.price - a.price);
    else if (sort === "sales") products.sort((a, b) => b.sales - a.sales);
    else if (sort === "newest") products.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    else products.sort((a, b) => b.sales - a.sales);
    sendJson(res, 200, products.map((p) => enrichProduct(store, p)));
    return true;
  }

  /* --- Public: Single product --- */
  if (req.method === "GET" && /^\/api\/products\/[^/]+$/.test(url.pathname)) {
    const id = url.pathname.split("/").pop();
    const p = store.products.find((pp) => pp.id === id);
    if (!p) { sendJson(res, 404, { message: "商品不存在" }); return true; }
    const reviews = store.reviews.filter((r) => r.productId === id).map((r) => {
      const u = store.users.find((uu) => uu.id === r.userId);
      return { ...r, userName: u ? u.name : "匿名用户", userAvatar: u ? u.avatar : "" };
    }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    sendJson(res, 200, { ...enrichProduct(store, p), reviews });
    return true;
  }

  /* --- Public: Categories --- */
  if (req.method === "GET" && url.pathname === "/api/categories") {
    sendJson(res, 200, store.categories.sort((a, b) => a.order - b.order));
    return true;
  }

  /* ===== Authenticated routes ===== */
  const user = authenticate(req, store);
  if (!user) { sendJson(res, 401, { message: "请先登录" }); return true; }

  if (req.method === "POST" && url.pathname === "/api/logout") {
    store.sessions = store.sessions.filter((s) => s.token !== req.headers.authorization.slice(7));
    writeStore(store);
    sendJson(res, 200, { message: "已退出" }); return true;
  }

  if (req.method === "GET" && url.pathname === "/api/me") {
    sendJson(res, 200, { id: user.id, username: user.username, role: user.role, name: user.name, phone: user.phone, email: user.email, avatar: user.avatar });
    return true;
  }

  if (req.method === "PUT" && url.pathname === "/api/me") {
    const body = await parseBody(req);
    if (body.name !== undefined) user.name = body.name;
    if (body.phone !== undefined) user.phone = body.phone;
    if (body.email !== undefined) user.email = body.email;
    if (body.avatar !== undefined) user.avatar = body.avatar;
    writeStore(store);
    sendJson(res, 200, { id: user.id, username: user.username, role: user.role, name: user.name, phone: user.phone, email: user.email, avatar: user.avatar });
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/change-password") {
    const body = await parseBody(req);
    if (!body.oldPassword || !body.newPassword) { sendJson(res, 400, { message: "请填写完整" }); return true; }
    if (hashPassword(body.oldPassword) !== user.passwordHash) { sendJson(res, 400, { message: "原密码错误" }); return true; }
    if (body.newPassword.length < 6) { sendJson(res, 400, { message: "新密码至少6位" }); return true; }
    user.passwordHash = hashPassword(body.newPassword);
    writeStore(store);
    sendJson(res, 200, { message: "密码已修改" }); return true;
  }

  /* ===== Cart ===== */
  if (req.method === "GET" && url.pathname === "/api/cart") {
    sendJson(res, 200, enrichCartItems(store, store.carts[user.id] || []));
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/cart/add") {
    const body = await parseBody(req);
    const qty = Number(body.quantity) || 1;
    if (!body.productId) { sendJson(res, 400, { message: "参数不完整" }); return true; }
    const product = store.products.find((p) => p.id === body.productId);
    if (!product || product.status !== "on_sale") { sendJson(res, 404, { message: "商品不存在或已下架" }); return true; }
    if (!store.carts[user.id]) store.carts[user.id] = [];
    const existing = store.carts[user.id].find((i) => i.productId === body.productId);
    if (existing) { existing.quantity += qty; } else { store.carts[user.id].push({ productId: body.productId, quantity: qty }); }
    writeStore(store);
    sendJson(res, 200, enrichCartItems(store, store.carts[user.id]));
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/cart/update") {
    const body = await parseBody(req);
    if (!store.carts[user.id]) { sendJson(res, 200, []); return true; }
    const item = store.carts[user.id].find((i) => i.productId === body.productId);
    if (item) {
      const qty = Number(body.quantity) || 0;
      if (qty <= 0) store.carts[user.id] = store.carts[user.id].filter((i) => i.productId !== body.productId);
      else item.quantity = qty;
    }
    writeStore(store);
    sendJson(res, 200, enrichCartItems(store, store.carts[user.id]));
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/cart/remove") {
    const body = await parseBody(req);
    if (store.carts[user.id]) {
      store.carts[user.id] = store.carts[user.id].filter((i) => i.productId !== body.productId);
    }
    writeStore(store);
    sendJson(res, 200, enrichCartItems(store, store.carts[user.id] || []));
    return true;
  }

  /* ===== Addresses ===== */
  if (req.method === "GET" && url.pathname === "/api/addresses") {
    sendJson(res, 200, store.addresses.filter((a) => a.userId === user.id));
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/addresses") {
    const body = await parseBody(req);
    if (!body.name || !body.phone || !body.detail) { sendJson(res, 400, { message: "请填写完整地址信息" }); return true; }
    const id = generateId("ADDR", store.addresses);
    const isFirst = !store.addresses.some((a) => a.userId === user.id);
    if (body.isDefault) store.addresses.filter((a) => a.userId === user.id).forEach((a) => { a.isDefault = false; });
    store.addresses.push({
      id, userId: user.id, name: body.name, phone: body.phone,
      province: body.province || "", city: body.city || "", district: body.district || "", detail: body.detail,
      isDefault: isFirst || !!body.isDefault
    });
    writeStore(store);
    sendJson(res, 201, store.addresses.filter((a) => a.userId === user.id));
    return true;
  }

  if (req.method === "PUT" && /^\/api\/addresses\/[^/]+$/.test(url.pathname)) {
    const addrId = url.pathname.split("/").pop();
    const addr = store.addresses.find((a) => a.id === addrId && a.userId === user.id);
    if (!addr) { sendJson(res, 404, { message: "地址不存在" }); return true; }
    const body = await parseBody(req);
    if (body.name !== undefined) addr.name = body.name;
    if (body.phone !== undefined) addr.phone = body.phone;
    if (body.province !== undefined) addr.province = body.province;
    if (body.city !== undefined) addr.city = body.city;
    if (body.district !== undefined) addr.district = body.district;
    if (body.detail !== undefined) addr.detail = body.detail;
    if (body.isDefault) {
      store.addresses.filter((a) => a.userId === user.id).forEach((a) => { a.isDefault = false; });
      addr.isDefault = true;
    }
    writeStore(store);
    sendJson(res, 200, store.addresses.filter((a) => a.userId === user.id));
    return true;
  }

  if (req.method === "DELETE" && /^\/api\/addresses\/[^/]+$/.test(url.pathname)) {
    const addrId = url.pathname.split("/").pop();
    const idx = store.addresses.findIndex((a) => a.id === addrId && a.userId === user.id);
    if (idx === -1) { sendJson(res, 404, { message: "地址不存在" }); return true; }
    store.addresses.splice(idx, 1);
    writeStore(store);
    sendJson(res, 200, store.addresses.filter((a) => a.userId === user.id));
    return true;
  }

  /* ===== Orders (User) ===== */
  if (req.method === "POST" && url.pathname === "/api/orders/checkout") {
    const body = await parseBody(req);
    const cartItems = store.carts[user.id] || [];
    if (!cartItems.length) { sendJson(res, 400, { message: "购物车为空" }); return true; }

    let addressSnapshot = "未设置收货地址";
    if (body.addressId) {
      const addr = store.addresses.find((a) => a.id === body.addressId && a.userId === user.id);
      if (addr) addressSnapshot = addr.province + addr.city + addr.district + " " + addr.detail + "（" + addr.name + " " + addr.phone + "）";
    } else {
      const defaultAddr = store.addresses.find((a) => a.userId === user.id && a.isDefault);
      if (defaultAddr) addressSnapshot = defaultAddr.province + defaultAddr.city + defaultAddr.district + " " + defaultAddr.detail + "（" + defaultAddr.name + " " + defaultAddr.phone + "）";
    }

    const orderItems = [];
    let totalAmount = 0;
    for (const ci of cartItems) {
      const product = store.products.find((p) => p.id === ci.productId);
      if (!product) continue;
      if (product.stock < ci.quantity) { sendJson(res, 400, { message: product.name + " 库存不足" }); return true; }
      const lineAmount = product.price * ci.quantity;
      totalAmount += lineAmount;
      orderItems.push({ productId: product.id, productName: product.name, productImage: product.images[0] || "", price: product.price, quantity: ci.quantity, lineAmount });
    }
    if (!orderItems.length) { sendJson(res, 400, { message: "没有可下单的商品" }); return true; }

    for (const item of orderItems) {
      const product = store.products.find((p) => p.id === item.productId);
      product.stock -= item.quantity;
      product.sales += item.quantity;
    }

    const orderId = generateId("ORD", store.orders);
    const order = {
      id: orderId, orderNo: generateOrderNo(), userId: user.id,
      status: "待兑换", totalAmount: Math.round(totalAmount * 100) / 100,
      items: orderItems, address: addressSnapshot, createdAt: new Date().toISOString()
    };
    store.orders.push(order);
    store.carts[user.id] = [];
    writeStore(store);
    sendJson(res, 201, order);
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/orders/pay") {
    const body = await parseBody(req);
    const order = store.orders.find((o) => o.id === body.orderId && o.userId === user.id);
    if (!order) { sendJson(res, 404, { message: "订单不存在" }); return true; }
    if (order.status !== "待兑换" && order.status !== "待付款") { sendJson(res, 400, { message: "订单状态不允许兑换" }); return true; }
    order.status = "待发货";
    order.paidAt = new Date().toISOString();
    writeStore(store);
    sendJson(res, 200, order);
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/orders/cancel") {
    const body = await parseBody(req);
    const order = store.orders.find((o) => o.id === body.orderId && o.userId === user.id);
    if (!order) { sendJson(res, 404, { message: "订单不存在" }); return true; }
    if (order.status !== "待兑换" && order.status !== "待付款") { sendJson(res, 400, { message: "仅待兑换订单可取消" }); return true; }
    order.status = "已取消";
    for (const item of order.items) {
      const product = store.products.find((p) => p.id === item.productId);
      if (product) { product.stock += item.quantity; product.sales -= item.quantity; }
    }
    writeStore(store);
    sendJson(res, 200, order);
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/orders/confirm") {
    const body = await parseBody(req);
    const order = store.orders.find((o) => o.id === body.orderId && o.userId === user.id);
    if (!order) { sendJson(res, 404, { message: "订单不存在" }); return true; }
    if (order.status !== "已发货") { sendJson(res, 400, { message: "订单状态不允许确认收货" }); return true; }
    order.status = "已完成";
    order.completedAt = new Date().toISOString();
    writeStore(store);
    sendJson(res, 200, order);
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/orders") {
    const statusFilter = params.get("status");
    let orders = store.orders.filter((o) => o.userId === user.id);
    if (statusFilter) orders = orders.filter((o) => o.status === statusFilter);
    orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    sendJson(res, 200, orders);
    return true;
  }

  /* ===== Reviews ===== */
  if (req.method === "POST" && url.pathname === "/api/reviews") {
    const body = await parseBody(req);
    if (!body.productId || !body.orderId || !body.rating) { sendJson(res, 400, { message: "参数不完整" }); return true; }
    const order = store.orders.find((o) => o.id === body.orderId && o.userId === user.id && o.status === "已完成");
    if (!order) { sendJson(res, 400, { message: "只能评价已完成的订单" }); return true; }
    if (store.reviews.some((r) => r.productId === body.productId && r.orderId === body.orderId && r.userId === user.id)) {
      sendJson(res, 400, { message: "已评价过该商品" }); return true;
    }
    const review = {
      id: generateId("REV", store.reviews), productId: body.productId, orderId: body.orderId,
      userId: user.id, rating: Math.min(5, Math.max(1, Number(body.rating))),
      content: body.content || "", createdAt: new Date().toISOString()
    };
    store.reviews.push(review);
    writeStore(store);
    sendJson(res, 201, review);
    return true;
  }

  /* ===== Admin Routes ===== */
  if (user.role !== "admin") { sendJson(res, 403, { message: "无权限" }); return true; }

  if (req.method === "GET" && url.pathname === "/api/admin/dashboard") {
    const totalUsers = store.users.filter((u) => u.role === "user").length;
    const totalProducts = store.products.length;
    const onSaleProducts = store.products.filter((p) => p.status === "on_sale").length;
    const totalOrders = store.orders.length;
    const pendingOrders = store.orders.filter((o) => o.status === "待发货").length;
    const totalRevenue = store.orders.filter((o) => o.status !== "已取消").reduce((s, o) => s + o.totalAmount, 0);
    const todayOrders = store.orders.filter((o) => o.createdAt.startsWith(new Date().toISOString().slice(0, 10))).length;
    const lowStockProducts = store.products.filter((p) => p.stock <= 10 && p.status === "on_sale").map((p) => ({ id: p.id, name: p.name, stock: p.stock }));
    sendJson(res, 200, { totalUsers, totalProducts, onSaleProducts, totalOrders, pendingOrders, totalRevenue: Math.round(totalRevenue * 100) / 100, todayOrders, lowStockProducts });
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/admin/products") {
    sendJson(res, 200, store.products.map((p) => enrichProduct(store, p)));
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/admin/products") {
    const body = await parseBody(req);
    if (!body.name || body.price === undefined) { sendJson(res, 400, { message: "商品名称和价格必填" }); return true; }
    const id = "PRD" + String(store.products.length + 1).padStart(5, "0");
    const product = {
      id, name: body.name, categoryId: body.categoryId || store.categories[0]?.id || "",
      price: Number(body.price), originalPrice: Number(body.originalPrice) || Number(body.price),
      description: body.description || "", images: body.images || [body.image || "https://dummyimage.com/400x400/4f46e5/ffffff&text=" + encodeURIComponent(body.name)],
      stock: Number(body.stock) || 0, sales: 0, status: body.status || "on_sale",
      tags: body.tags || [], createdAt: new Date().toISOString()
    };
    store.products.push(product);
    writeStore(store);
    sendJson(res, 201, enrichProduct(store, product));
    return true;
  }

  if (req.method === "PUT" && /^\/api\/admin\/products\/[^/]+$/.test(url.pathname)) {
    const id = url.pathname.split("/").pop();
    const p = store.products.find((pp) => pp.id === id);
    if (!p) { sendJson(res, 404, { message: "商品不存在" }); return true; }
    const body = await parseBody(req);
    if (body.name !== undefined) p.name = body.name;
    if (body.categoryId !== undefined) p.categoryId = body.categoryId;
    if (body.price !== undefined) p.price = Number(body.price);
    if (body.originalPrice !== undefined) p.originalPrice = Number(body.originalPrice);
    if (body.description !== undefined) p.description = body.description;
    if (body.images !== undefined) p.images = body.images;
    if (body.image !== undefined) p.images = [body.image];
    if (body.stock !== undefined) p.stock = Number(body.stock);
    if (body.status !== undefined) p.status = body.status;
    if (body.tags !== undefined) p.tags = body.tags;
    writeStore(store);
    sendJson(res, 200, enrichProduct(store, p));
    return true;
  }

  if (req.method === "DELETE" && /^\/api\/admin\/products\/[^/]+$/.test(url.pathname)) {
    const id = url.pathname.split("/").pop();
    const p = store.products.find((pp) => pp.id === id);
    if (!p) { sendJson(res, 404, { message: "商品不存在" }); return true; }
    p.status = "off_sale";
    writeStore(store);
    sendJson(res, 200, { message: "已下架" });
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/admin/categories") {
    sendJson(res, 200, store.categories);
    return true;
  }

  if (req.method === "POST" && url.pathname === "/api/admin/categories") {
    const body = await parseBody(req);
    if (!body.name) { sendJson(res, 400, { message: "分类名称必填" }); return true; }
    const id = "CAT" + String(store.categories.length + 1).padStart(3, "0");
    store.categories.push({ id, name: body.name, icon: body.icon || "📦", order: store.categories.length });
    writeStore(store);
    sendJson(res, 201, store.categories);
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/admin/orders") {
    const orders = store.orders.map((o) => enrichOrder(store, o)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    sendJson(res, 200, orders);
    return true;
  }

  if (req.method === "PATCH" && /^\/api\/admin\/orders\/[^/]+$/.test(url.pathname)) {
    const id = url.pathname.split("/").pop();
    const body = await parseBody(req);
    const order = store.orders.find((o) => o.id === id);
    if (!order) { sendJson(res, 404, { message: "订单不存在" }); return true; }
    const allowed = new Set(["待兑换", "待付款", "待发货", "已发货", "已完成", "已取消"]);
    if (!allowed.has(body.status)) { sendJson(res, 400, { message: "非法状态" }); return true; }
    order.status = body.status;
    writeStore(store);
    sendJson(res, 200, enrichOrder(store, order));
    return true;
  }

  if (req.method === "GET" && url.pathname === "/api/admin/users") {
    const users = store.users.filter((u) => u.role === "user").map((u) => ({
      id: u.id, username: u.username, name: u.name, phone: u.phone, email: u.email, createdAt: u.createdAt,
      orderCount: store.orders.filter((o) => o.userId === u.id).length,
      totalSpent: store.orders.filter((o) => o.userId === u.id && o.status !== "已取消").reduce((s, o) => s + o.totalAmount, 0)
    }));
    sendJson(res, 200, users);
    return true;
  }

  return false;
}

/* ===== HTTP Server ===== */
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://" + req.headers.host);
    if (url.pathname.startsWith("/api/")) {
      const handled = await handleApi(req, res, url);
      if (!handled) sendJson(res, 404, { message: "API not found" });
      return;
    }
    if (url.pathname === "/" || url.pathname === "/index.html") { sendFile(res, path.join(PUBLIC_DIR, "index.html")); return; }
    if (url.pathname === "/admin" || url.pathname === "/admin.html") { sendFile(res, path.join(PUBLIC_DIR, "admin.html")); return; }
    if (url.pathname === "/login" || url.pathname === "/login.html") { sendFile(res, path.join(PUBLIC_DIR, "login.html")); return; }
    const safePath = path.normalize(url.pathname).replace(/^(\.\.[\/\\])+/, "");
    const filePath = path.join(PUBLIC_DIR, safePath);
    if (!filePath.startsWith(PUBLIC_DIR)) { sendJson(res, 403, { message: "Forbidden" }); return; }
    sendFile(res, filePath);
  } catch (error) {
    sendJson(res, error.message === "Invalid JSON" ? 400 : 500, { message: error.message || "Internal server error" });
  }
});

server.listen(PORT, () => {
  console.log("🎁 员工福利商城运行在 http://localhost:" + PORT);
});
