// GitHub Pages has no server-side routing: a deep link such as /raw/work/R-0412 must load the app, which then shows the page.
import { copyFileSync } from "node:fs";
copyFileSync("dist/index.html", "dist/404.html");
console.log("dist/404.html written");
