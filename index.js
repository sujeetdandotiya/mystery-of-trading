const express = require("express");
const mongoose = require("mongoose");
const session = require("express-session");
const path = require("path");
const multer = require("multer");
const fs = require("fs");

const app = express();

/* ===============================
1️⃣ MongoDB Connection
================================ */
mongoose
  .connect("mongodb://127.0.0.1:27017/school_erp")
  .then(() => console.log("✅ MongoDB Connected: school_erp"))
  .catch((err) => console.error("❌ MongoDB Error:", err));

/* ===============================
2️⃣ File Upload (Multer)
================================ */
const uploadDir = path.join(__dirname, "public/uploads");
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, Date.now() + "-" + file.originalname),
});
const upload = multer({ storage });
app.use("/uploads", express.static(uploadDir));

/* ===============================
3️⃣ Schemas & Models
================================ */
const schoolSchema = new mongoose.Schema(
  {
    school_id_custom: { type: String, unique: true, required: true },
    school_name: { type: String, required: true },
    slug: { type: String },
    school_code: { type: String, required: true, unique: true },
    email: { type: String, required: true },
    phone: { type: String, required: true },
    address: { type: String, required: true },
    logo: { type: String },
    status: { type: String, default: "active" },
    username: { type: String },
    password: { type: String },
  },
  { timestamps: true },
);
const School = mongoose.model("School", schoolSchema);

const adminSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role: { type: String, default: "super_admin" },
});
const Admin = mongoose.model("Admin", adminSchema, "admin");

/* ===============================
4️⃣ Middleware
================================ */
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use("/admin", express.static(path.join(__dirname, "public/admin")));
app.use(express.static(path.join(__dirname, "public")));

app.use(
  session({
    secret: "sujeet_secret_key_2026",
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 24, secure: false, httpOnly: true },
  }),
);

/* ===============================
5️⃣ Auth Middleware
================================ */
function isSuperAdmin(req, res, next) {
  if (req.session?.role === "super_admin") return next();
  res.status(401).send(`
    <div style="text-align:center;padding:50px">
      <h2>⛔ Access Denied</h2>
      <a href="/admin/index.html">Login</a>
    </div>
  `);
}

function isSchoolAdmin(req, res, next) {
  if (req.session?.role !== "school_admin") return res.redirect("/");
  if (req.params.slug && req.session.slug !== req.params.slug) {
    return res.redirect(`/login/${req.params.slug}`);
  }
  next();
}

/* ===============================
6️⃣ Routes
================================ */
app.get("/", (req, res) => res.redirect("/admin/index.html"));

/* ===============================
7️⃣ Dashboards
================================ */
app.get("/super-admin-dashboard", isSuperAdmin, (req, res) =>
  res.sendFile(path.join(__dirname, "public/admin/dashboard.html")),
);

app.get("/school-dashboard/:slug", isSchoolAdmin, (req, res) =>
  res.sendFile(path.join(__dirname, "public/admin/school-dashboard.html")),
);

/* ===============================
8️⃣ Super Admin Login
================================ */
app.post("/super-admin-login", async (req, res) => {
  const { username, password } = req.body;
  const adminUser = await Admin.findOne({ username, password });
  if (adminUser) {
    req.session.isLoggedIn = true;
    req.session.role = "super_admin";
    return res.redirect("/super-admin-dashboard");
  }
  res.send("Invalid Login");
});

/* ===============================
9️⃣ School Admin Login (Old: school_code + custom password)
================================ */
app.post("/school-admin-login", async (req, res) => {
  const { school_code, password } = req.body;
  const school = await School.findOne({ school_code });
  if (school && school.school_id_custom === password) {
    req.session.isLoggedIn = true;
    req.session.role = "school_admin";
    req.session.school_id = school.school_id_custom;
    req.session.slug = school.slug;
    return res.redirect(`/school-dashboard/${school.slug}`);
  }
  res.send("Invalid School Login");
});

/* ===============================
🔟 Add School API
================================ */
app.post(
  "/api/add-school",
  upload.single("logo"),
  isSuperAdmin,
  async (req, res) => {
    try {
      const { school_name, school_code, email, phone, address } = req.body;
      if (await School.findOne({ school_code }))
        return res.json({ error: "School code exists" });

      const slug = school_name
        .toLowerCase()
        .replace(/ /g, "-")
        .replace(/[^\w-]+/g, "");
      const year = new Date().getFullYear();
      const count = await School.countDocuments({
        school_id_custom: { $regex: `^${year}` },
      });
      const seq = String(count + 1).padStart(3, "0");
      const school_id_custom = `${year}${seq}`;

      const school = new School({
        school_id_custom,
        school_name,
        slug,
        school_code,
        email,
        phone,
        address,
        logo: req.file ? req.file.filename : "",
      });

      await school.save();
      res.json({ success: true, school_id_custom });
    } catch (err) {
      console.error(err);
      res.json({ error: "Server error" });
    }
  },
);

/* ===============================
Get School By Slug
================================ */
app.get("/api/school-by-slug/:slug", async (req, res) => {
  const school = await School.findOne({ slug: req.params.slug });
  if (!school) return res.json({ success: false, message: "School not found" });
  res.json(school);
});

/* ===============================
Get All Schools
================================ */
app.get("/api/schools", isSuperAdmin, async (req, res) => {
  const schools = await School.find()
    .sort({ createdAt: -1 })
    .select(
      "school_id_custom school_name slug school_code email logo status username",
    );
  res.json(schools);
});

/* ===============================
Update School Login API
================================ */
app.put("/api/update-school-login", isSuperAdmin, async (req, res) => {
  try {
    const { slug, username, password } = req.body;
    if (!slug || !username || !password)
      return res.json({ success: false, message: "All fields are required" });

    const school = await School.findOne({ slug });
    if (!school)
      return res.json({ success: false, message: "School not found" });

    school.username = username;
    school.password = password;
    await school.save();

    res.json({ success: true, message: "Login Updated Successfully ✔" });
  } catch (err) {
    console.error(err);
    res.json({ success: false, message: "Server Error" });
  }
});

/* ===============================
🆕 School Login API (slug + username/password)
================================ */
app.post("/api/school-login", async (req, res) => {
  const { slug, username, password } = req.body;
  if (!slug || !username || !password)
    return res.json({ success: false, message: "All fields required" });

  const school = await School.findOne({ slug });
  if (!school) return res.json({ success: false, message: "School not found" });

  if (school.username === username && school.password === password) {
    req.session.isLoggedIn = true;
    req.session.role = "school_admin";
    req.session.slug = slug;
    req.session.school_id = school.school_id_custom;
    return res.json({ success: true, redirect: `/school-dashboard/${slug}` });
  }

  return res.json({ success: false, message: "Invalid credentials" });
});

/* ===============================
Serve school login page dynamically via slug
================================ */
app.get("/login/:slug", (req, res) => {
  res.sendFile(path.join(__dirname, "public/admin/school-login.html"));
});

/* ===============================
Logout
================================ */
app.get("/logout", (req, res) => {
  req.session.destroy(() => res.redirect("/admin/index.html"));
});

/* ===============================
🆕 Update School Status API
================================ */
app.put("/api/update-school-status/:slug", isSuperAdmin, async (req, res) => {
  try {
    const { slug } = req.params;
    let { status } = req.body;

    if (!status)
      return res.json({ success: false, message: "Status is required" });

    status = status.toLowerCase();
    if (!["active", "deactive"].includes(status))
      return res.json({ success: false, message: "Invalid status value" });

    const school = await School.findOne({ slug });
    if (!school)
      return res.json({ success: false, message: "School not found" });

    school.status = status;
    await school.save();

    res.json({ success: true, message: `School status updated to ${status}` });
  } catch (err) {
    console.error(err);
    res.json({ success: false, message: "Server Error" });
  }
});

/* ===============================
🆕 Toggle School Status API
================================ */
app.put("/api/toggle-school-status/:slug", isSuperAdmin, async (req, res) => {
  try {
    const { slug } = req.params;
    const school = await School.findOne({ slug });
    if (!school)
      return res.json({ success: false, message: "School not found" });

    school.status = school.status === "active" ? "deactive" : "active";
    await school.save();

    res.json({
      success: true,
      status: school.status,
      message: "Status toggled ✔",
    });
  } catch (err) {
    console.error(err);
    res.json({ success: false, message: "Server Error" });
  }
});

/* ===============================
Admin Direct Login API
================================ */
app.post("/api/admin-login", async (req, res) => {
  const { username, password, slug } = req.body;

  const adminUser = await Admin.findOne({ username, password });
  if (!adminUser)
    return res.json({ success: false, message: "Invalid admin login" });

  if (slug) {
    // Login as school admin via slug
    const school = await School.findOne({ slug });
    if (!school)
      return res.json({ success: false, message: "School not found" });

    req.session.isLoggedIn = true;
    req.session.role = "school_admin";
    req.session.slug = slug;
    req.session.school_id = school.school_id_custom;

    return res.json({ success: true, redirect: `/school-dashboard/${slug}` });
  } else {
    // Login as super admin
    req.session.isLoggedIn = true;
    req.session.role = "super_admin";
    return res.json({
      success: true,
      redirect: "/admin/school-dashboard.html",
    });
  }
});

/* ===============================
Server Start
================================ */
const PORT = 3000;
app.listen(PORT, () =>
  console.log("🚀 Server running: http://localhost:" + PORT),
);
