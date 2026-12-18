import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { applyTheme, initialTheme } from "./lib/theme";

applyTheme(initialTheme());

if (!window.location.hash) {
  window.location.hash = "#/";
}

createRoot(document.getElementById("root")!).render(<App />);
