/**
 * Starts the review page: npm run review, then open http://localhost:3000.
 * PORT sets the port. The page never calls OpenRouter, so it needs no key.
 */

import { createApp } from "./server.ts";

const port = Number(process.env.PORT ?? 3000);
createApp().listen(port, "127.0.0.1", () => {
  console.log(`living portraits review on http://localhost:${port}`);
});
