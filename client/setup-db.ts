import { spawn } from "node:child_process";

const commands: Array<{ cmd: string; args: string[]; label: string }> = [
  { cmd: "pnpm", args: ["drizzle-kit", "generate"], label: "Generate migrations" },
  { cmd: "pnpm", args: ["drizzle-kit", "migrate"], label: "Apply migrations" },
];

const run = (cmd: string, args: string[], label: string) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "inherit" });
    child.on("exit", (code) => {
      if (code === 0) return resolve();
      reject(new Error(`${label} failed with exit code ${code ?? "unknown"}`));
    });
  });

async function main() {
  try {
    for (const { cmd, args, label } of commands) {
      console.log(`\n== ${label} ==`);
      await run(cmd, args, label);
    }
    console.log("\nDatabase schema setup complete ✅");
  } catch (error) {
    console.error("\nDatabase schema setup failed:", error);
    process.exit(1);
  }
}

main();
