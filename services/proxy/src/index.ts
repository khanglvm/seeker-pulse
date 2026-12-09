import { loadConfig, loadDotEnv } from "./config.js";
import { createProxyServer } from "./server.js";

loadDotEnv([".env", "../../.env"]);
const config = loadConfig(process.env);
const { server, upstream } = createProxyServer({ config });

server.listen(config.port, config.host, () => {
  const active = upstream.getActiveProviderInfo();
  console.log(
    `[seeker-pulse-proxy] listening on http://${config.host}:${config.port} ` +
      `(provider=${active.provider}, plan=${active.plan}, keyConfigured=${active.keyConfigured})`
  );
});
