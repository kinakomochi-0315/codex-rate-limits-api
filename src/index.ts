import { createApp } from "./app";
import { CodexAppServerClient } from "./codexAppServerClient";

const DEFAULT_PORT = 3000;

/**
 * APIサーバーの起動に必要な環境変数を読み込みます。
 */
function loadConfig() {
    const apiToken = Bun.env.RATE_LIMITS_API_TOKEN;

    if (!apiToken) {
        throw new Error("RATE_LIMITS_API_TOKEN is required");
    }

    return {
        apiToken,
        codexBin: Bun.env.CODEX_BIN ?? "codex",
        port: Number(Bun.env.PORT ?? DEFAULT_PORT),
    };
}

const config = loadConfig();
const codexClient = new CodexAppServerClient({ codexBin: config.codexBin });

/**
 * HTTP層とCodex App Serverクライアントを接続して起動します。
 */
const app = createApp({
    apiToken: config.apiToken,
    readRateLimits: () => codexClient.readRateLimits(),
}).listen(config.port);

console.log(`Codex rate limits API is running at ${app.server?.hostname}:${app.server?.port}`);
