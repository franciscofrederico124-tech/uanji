import express from "express";
import session from "express-session";
import { engine } from "express-handlebars";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import login from "./src/controllers/login.js";
import logout from "./src/controllers/logout.js";
import uanji from "./src/services/ia/uangi.js"

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(
  "/bootstrap",
  express.static(path.join(__dirname, "node_modules/bootstrap/dist")),
);

app.use(
  "/bootstrap-icons",
  express.static(path.join(__dirname, "node_modules/bootstrap-icons/font")),
);

app.use(express.static(path.join(__dirname, "./public")));

app.engine(
  "hbs",
  engine({
    extname: ".hbs",
    defaultLayout: false,
  }),
);

app.set("view engine", "hbs");
app.set("views", path.join(__dirname, "src", "pages"));

app.use(
  session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: false,
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000,
    },
  }),
);

// Rotas
app.get("/", (req, res) => {
  res.redirect("/login");
});

app.get("/dashboard", (req, res) => {
  if (!req.session?.authenticated) {
    return res.redirect("/login");
  }

  res.render("dashboard");
});

app.get("/login", (req, res) => {
  if (req.session?.authenticated) {
    return res.redirect("/dashboard");
  }

  res.render("login");
});

app.post("/login", login);
app.get("/logout", logout);
app.post("/uanji", uanji);

app.get("/ping", (req, res) => {
  res.json({
    status: "online",
    application: "UANJI",
    timestamp: new Date(),
  });
});

// Servidor
app.listen(PORT, () => {
  console.log(`UANJI activo em http://localhost:${PORT}`);
});
