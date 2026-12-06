import "dotenv/config";
import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";

const env = loadEnv();
const app = createApp();

const onListen = () => {
  console.log(`Backend running on ${env.HOST ?? "0.0.0.0"}:${env.PORT}`);
};

if (env.HOST !== undefined) {
  app.listen(env.PORT, env.HOST, onListen);
} else {
  app.listen(env.PORT, onListen);
}
