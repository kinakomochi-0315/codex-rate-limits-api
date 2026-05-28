import { describe, expect, test } from "bun:test";
import { createApp } from "./app";
import { CodexAppServerError, CodexAppServerTimeoutError } from "./codexAppServerClient";
import type { GetAccountRateLimitsResponse } from "./codexAppServerTypes";

const apiToken = "test-token";

const rateLimitsResponse: GetAccountRateLimitsResponse = {
    rateLimits: {
        limitId: "codex",
        limitName: "Codex",
        primary: {
            usedPercent: 25,
            windowDurationMins: 300,
            resetsAt: 1_800_000_000,
        },
        secondary: null,
        credits: {
            hasCredits: true,
            unlimited: false,
            balance: "100",
        },
        planType: "plus",
        rateLimitReachedType: null,
    },
    rateLimitsByLimitId: null,
};

const apiPath = "/api/codex-rate-limits";

function createRequest(path = apiPath, token?: string) {
    return new Request(`http://localhost${path}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
}

describe("GET /api/codex-rate-limits", () => {
    test("Authorizationヘッダがない場合は401を返す", async () => {
        const app = createApp({
            apiToken,
            readRateLimits: async () => rateLimitsResponse,
        });

        const response = await app.handle(createRequest());

        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({ error: "unauthorized" });
    });

    test("Bearerトークンが一致しない場合は401を返す", async () => {
        const app = createApp({
            apiToken,
            readRateLimits: async () => rateLimitsResponse,
        });

        const response = await app.handle(createRequest(apiPath, "wrong-token"));

        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({ error: "unauthorized" });
    });

    test("Bearerトークンが一致する場合はApp Serverのresultをそのまま返す", async () => {
        const app = createApp({
            apiToken,
            readRateLimits: async () => rateLimitsResponse,
        });

        const response = await app.handle(createRequest(apiPath, apiToken));

        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(await response.json()).toEqual(rateLimitsResponse);
    });

    test("App Serverが失敗した場合は502を返す", async () => {
        const app = createApp({
            apiToken,
            readRateLimits: async () => {
                throw new CodexAppServerError("upstream failed");
            },
        });

        const response = await app.handle(createRequest(apiPath, apiToken));

        expect(response.status).toBe(502);
        expect(await response.json()).toEqual({
            error: "codex_app_server_error",
            message: "upstream failed",
        });
    });

    test("App Serverがタイムアウトした場合は504を返す", async () => {
        const app = createApp({
            apiToken,
            readRateLimits: async () => {
                throw new CodexAppServerTimeoutError("request timed out");
            },
        });

        const response = await app.handle(createRequest(apiPath, apiToken));

        expect(response.status).toBe(504);
        expect(await response.json()).toEqual({
            error: "codex_app_server_timeout",
            message: "request timed out",
        });
    });
});
