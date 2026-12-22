import fs from "node:fs";
import { build } from "esbuild";
process.chdir(import.meta.dirname);
const { outputFiles } = await build({ entryPoints: ["main.js"], bundle: true, minify: true, write: false, format: "iife", target: "es2022", loader: { ".json": "json" } });
const js = outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const dir = "node_modules/@fontsource-variable/archivo/files/archivo-";
const fonts = [["latin", "U+0000-00FF,U+0131,U+2000-206F,U+20AC,U+2122"], ["latin-ext", "U+0100-02BA,U+1E00-1E9F"]].map(([set, range]) =>
  `@font-face{font-family:Archivo;font-weight:100 900;font-stretch:62% 125%;font-display:swap;unicode-range:${range};src:url(data:font/woff2;base64,${fs.readFileSync(`${dir}${set}-wdth-normal.woff2`, "base64")}) format("woff2")}`).join("\n");
const html = fs.readFileSync("template.html", "utf8").replace("/*FONTS*/", () => fonts).replace("/*APP*/", () => js);
fs.writeFileSync("../index.html", html);
console.log("index.html", Math.round(html.length / 1024), "kB");
