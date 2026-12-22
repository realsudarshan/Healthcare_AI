// Starts the Next.js app and the FastAPI backend together: `pnpm dev`.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";

const FRONTEND_PORT = 3000;
const BACKEND_PORT = 8001;
const STARTUP_TIMEOUT_MS = 180_000;

const isWindows = process.platform === "win32";
const root = join(import.meta.dirname, "..");
const backendDirectory = join(root, "ai-backend");
const nextBinary = join(root, "node_modules", "next", "dist", "bin", "next");

function fail(message) {
  console.error(`\n[dev] ${message}\n`);
  process.exit(1);
}

function findPython() {
  const binDirectory = isWindows ? "Scripts" : "bin";
  const extension = isWindows ? ".exe" : "";

  for (const name of [".venv", "venv"]) {
    const directory = join(backendDirectory, name, binDirectory);
    if (existsSync(join(directory, `uvicorn${extension}`))) {
      return join(directory, `python${extension}`);
    }
  }
  return null;
}

function isPortInUse(port) {
  return new Promise((resolve) => {
    const socket = connect({ host: "localhost", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

const python = findPython();

if (!existsSync(nextBinary)) {
  fail("Frontend packages are missing. Run `pnpm install` first.");
}
if (!python) {
  fail(
    "The backend's Python packages are missing. Set them up once, as described in ai-backend/README.md."
  );
}
if (!existsSync(join(root, ".env.local"))) {
  fail("Copy .env.example to .env.local and fill in the values first.");
}

const [frontendBusy, backendBusy] = await Promise.all([
  isPortInUse(FRONTEND_PORT),
  isPortInUse(BACKEND_PORT),
]);

if (frontendBusy || backendBusy) {
  fail(
    `Port ${frontendBusy ? FRONTEND_PORT : BACKEND_PORT} is already in use. Stop whatever is running there, then try again.`
  );
}

const children = new Map();
let stopping = false;

function stop(exitCode) {
  if (stopping) {
    return;
  }
  stopping = true;

  for (const child of children.values()) {
    if (!child.pid || child.exitCode !== null) {
      continue;
    }
    if (isWindows) {
      // Both servers run worker processes, which plain kill() leaves behind.
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } else {
      child.kill("SIGTERM");
    }
  }
  process.exit(exitCode);
}

function start(name, command, args, cwd) {
  const child = spawn(command, args, { cwd, stdio: "inherit" });
  children.set(name, child);
  child.on("error", (error) => {
    console.error(`[dev] Could not start the ${name}: ${error.message}`);
    stop(1);
  });
  child.on("exit", (code) => {
    if (!stopping) {
      console.error(`[dev] The ${name} stopped, so everything is stopping.`);
      stop(code ?? 1);
    }
  });
}

start(
  "frontend",
  process.execPath,
  [nextBinary, "dev", "--turbo", "--port", String(FRONTEND_PORT)],
  root
);
start(
  "backend",
  python,
  [
    "-m",
    "uvicorn",
    "app.main:app",
    "--reload",
    "--reload-dir",
    "app",
    "--port",
    String(BACKEND_PORT),
  ],
  backendDirectory
);

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => stop(0));
}

const startedAt = Date.now();
const readyCheck = setInterval(async () => {
  const ready = await Promise.all([
    isPortInUse(FRONTEND_PORT),
    isPortInUse(BACKEND_PORT),
  ]);

  if (ready.every(Boolean)) {
    clearInterval(readyCheck);
    console.log(
      `\n[dev] Ready: app http://localhost:${FRONTEND_PORT}, backend http://localhost:${BACKEND_PORT}. Press Ctrl+C to stop both.\n`
    );
  } else if (Date.now() - startedAt > STARTUP_TIMEOUT_MS) {
    clearInterval(readyCheck);
    console.error("[dev] Still waiting for a server; check the output above.");
  }
}, 1000);
