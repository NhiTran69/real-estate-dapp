const { spawn } = require("child_process");
const path = require("path");

const isWindows = process.platform === "win32";
const npmCmd = isWindows ? "npm.cmd" : "npm";

const children = [];

const startProcess = (name, command, args) => {
  const child = spawn(command, args, {
    cwd: path.resolve(__dirname, ".."),
    stdio: "inherit",
    shell: isWindows,
  });

  child.on("exit", (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[${name}] exited with code ${code}`);
    }
  });

  children.push(child);
  return child;
};

startProcess("ipfs-server", "node", ["server/index.js"]);
startProcess("react-app", npmCmd, ["run", "start"]);

const shutdown = () => {
  for (const child of children) {
    if (!child.killed) {
      child.kill();
    }
  }
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
