import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/agents/events")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const [{ agentEvents }, { getSession }, { sessionToken }] = await Promise.all([
          import("#/features/agents/service.server"),
          import("#/features/auth/auth.server"),
          import("#/features/auth/http.server"),
        ]);
        const token = sessionToken(request);
        return agentEvents(request, () => Boolean(getSession(token)?.onboardingCompletedAt));
      },
    },
  },
});
