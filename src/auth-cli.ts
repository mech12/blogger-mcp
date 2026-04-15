import { runInteractiveAuth } from "./auth.js";

const portArg = process.argv.find((a) => a.startsWith("--port="));
const port = portArg ? Number(portArg.split("=")[1]) : 3737;

runInteractiveAuth(port).catch((err) => {
  console.error("Auth failed:", err);
  process.exit(1);
});
