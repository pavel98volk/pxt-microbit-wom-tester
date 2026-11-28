import "./ui/styles.css";
import { mountTesterApp } from "./ui/app.ts";

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) {
  throw new Error("Root #app element not found");
}

mountTesterApp(root);
