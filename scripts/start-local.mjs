// Cross-platform local start for Windows PowerShell, cmd, and bash.
// Usage: npm run start:local
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const isWin = process.platform === "win32";

function exe(name) {
  return isWin ? `${name}.cmd` : name;
}

function commandExists(name) {
  try {
    execFileSync(isWin ? "where.exe" : "which", [name], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function run(command, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: opts.cwd ?? root,
      stdio: opts.stdio ?? "inherit",
      env: opts.env ?? process.env,
      shell: isWin,
    });
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (signal) reject(new Error(`${command} ended by ${signal}`));
      else if ((code ?? 1) === 0) resolve();
      else reject(new Error(`${command} ${args.join(" ")} exited ${code}`));
    });
  });
}

function canConnect(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const finish = (open) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(400);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function waitForPort(port) {
  for (let attempt = 0; attempt < 240; attempt += 1) {
    if (await canConnect(port)) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

const funcBin = path.join(root, "api", "node_modules", ".bin", isWin ? "func.cmd" : "func");
let azurite;

function stopAzurite() {
  if (!azurite || azurite.killed || azurite.exitCode !== null) return;
  if (isWin) {
    spawn("taskkill", ["/pid", String(azurite.pid), "/t", "/f"], { stdio: "ignore", shell: isWin });
  } else {
    azurite.kill("SIGTERM");
  }
}

process.on("SIGINT", () => {
  stopAzurite();
  process.exit(130);
});
process.on("SIGTERM", () => {
  stopAzurite();
  process.exit(143);
});
process.on("exit", stopAzurite);

if (!fs.existsSync(path.join(root, "node_modules"))) {
  await run(exe("npm"), ["install"]);
}
if (!fs.existsSync(path.join(root, "api", "node_modules"))) {
  await run(exe("npm"), ["install", "--prefix", "api"]);
}
if (!fs.existsSync(funcBin) && !commandExists("func")) {
  console.log("Azure Functions Core Tools を api にインストールします（初回のみ時間がかかります）");
  await run(exe("npm"), ["install", "--no-save", "--prefix", "api", "azure-functions-core-tools@4"]);
}

fs.mkdirSync(path.join(root, "api", ".azurite"), { recursive: true });
fs.mkdirSync(path.join(root, "api", ".data"), { recursive: true });

const settingsPath = path.join(root, "api", "local.settings.json");
const settingsExample = path.join(root, "api", "local.settings.json.example");
if (!fs.existsSync(settingsPath)) {
  fs.copyFileSync(settingsExample, settingsPath);
  console.log("api/local.settings.json を example から作りました。秘密はここにだけ書き、コミットしないでください。");
}

if (!(await canConnect(10000))) {
  console.log("Azurite を起動します（Functions ホスト用）");
  const log = fs.openSync(path.join(root, "api", ".azurite", "azurite.log"), "a");
  azurite = spawn(exe("npx"), ["--yes", "azurite", "--silent", "--location", "api/.azurite", "--skipApiVersionCheck"], {
    cwd: root,
    stdio: ["ignore", log, log],
    detached: !isWin,
    shell: isWin,
  });
  const ready = (await waitForPort(10000)) && (await waitForPort(10002));
  if (!ready) {
    console.error("Azurite が起動しませんでした。api/.azurite/azurite.log を確認してください。");
    process.exit(1);
  }
}

await run(exe("npm"), ["run", "build"]);
await run(exe("npm"), ["run", "build", "--prefix", "api"]);

const env = {
  ...process.env,
  PATH: `${path.join(root, "api", "node_modules", ".bin")}${path.delimiter}${process.env.PATH ?? ""}`,
};
const swaArgs = ["start", "dist", "--api-location", "api", "--port", "4280", "--swa-config-location", "local"];
console.log("http://localhost:4280 を開きます");
console.log("未ログインならモックログインになります（local/staticwebapp.config.json）");
if (commandExists("swa")) {
  await run(exe("swa"), swaArgs, { env });
} else {
  await run(exe("npx"), ["--yes", "@azure/static-web-apps-cli", ...swaArgs], { env });
}
