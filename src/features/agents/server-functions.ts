import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
export const openAgent = createServerFn({ method: "POST" })
  .validator(z.object({ terminal: z.string().min(1).max(128), key: z.string().min(1).max(2048) }))
  .handler(async ({ data }) => {
    try {
      const { focusAgent } = await import("./service.server");
      await focusAgent(data);
      return { ok: true as const };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : "Could not open the agent.",
      };
    }
  });
