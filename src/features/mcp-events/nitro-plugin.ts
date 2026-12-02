import { definePlugin } from "nitro";
import { startEventDelivery } from "./delivery.server";

export default definePlugin((app) => {
  app.hooks.hook("close", startEventDelivery());
});
