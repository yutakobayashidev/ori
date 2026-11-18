import { execFile } from "node:child_process";
import { promisify } from "node:util";
const execute = promisify(execFile);
export async function focusHerdrApp(terminal: string) {
  try {
    const { stdout } = await execute(
      process.env.ORI_HERDR_APP_BIN || "herdr-app",
      ["do", "agent.focus", JSON.stringify({ terminal })],
      { timeout: 5000, maxBuffer: 1_000_000 },
    );
    const response = JSON.parse(stdout);
    if (response.error) throw new Error(String(response.error));
  } catch {
    throw new Error(
      "Could not focus the Herdr window. Open Herdr on this host, or use hc attach with the terminal address.",
    );
  }
}
