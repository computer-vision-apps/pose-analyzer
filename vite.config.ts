import { defineConfig } from "vite";
import host from "./vercel.json" with { type: "json" };
const headers=Object.fromEntries(host.headers[0].headers.map(h=>[h.key,h.value]));
const pagePolicy=headers["Content-Security-Policy"].replace("; frame-ancestors 'none'","");
export default defineConfig({
  base:"./",publicDir:false,build:{sourcemap:false},preview:{headers},
  plugins:[{name:"page-policy",apply:"build",transformIndexHtml:()=>[
    {tag:"meta",attrs:{"http-equiv":"Content-Security-Policy",content:pagePolicy},injectTo:"head-prepend"}
  ]}]
});
