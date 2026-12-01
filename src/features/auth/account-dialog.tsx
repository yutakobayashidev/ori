import { useRouteContext } from "@tanstack/react-router";
import { useState } from "react";
import { Dialog } from "#/components/dialog";
import { Button } from "#/components/ui/button";
import { authRequest } from "./auth-client";

export function AccountDialog({ onClose }: { onClose: () => void }) {
  const { auth } = useRouteContext({ from: "__root__" });
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  async function logout() {
    setSigningOut(true);
    setError("");
    try {
      await authRequest({ action: "logout" });
      window.location.assign("/login");
    } catch {
      setError("Unable to sign out. Please try again.");
      setSigningOut(false);
    }
  }
  return (
    <Dialog title="Account" onClose={onClose}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate font-medium">{auth.owner?.name}</p>
          <p className="truncate text-sm text-muted-foreground">{auth.owner?.email}</p>
        </div>
        <Button variant="outline" disabled={signingOut} onClick={() => void logout()}>
          {signingOut ? "Signing out…" : "Sign out"}
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
    </Dialog>
  );
}
