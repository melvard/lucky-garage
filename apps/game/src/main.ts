import { PACKAGE_NAME } from "@lucky-garage/embed";

/**
 * M0 placeholder page. Proves the workspace wiring (app → embed → render →
 * client → domain) builds and is served as static files. Replaced in M4.
 */
const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("Missing #app container");

const heading = document.createElement("h1");
heading.textContent = "Lucky Garage";

const note = document.createElement("p");
note.textContent = `Foundation build. Fictional credits only — no real money. (${PACKAGE_NAME})`;

app.replaceChildren(heading, note);
