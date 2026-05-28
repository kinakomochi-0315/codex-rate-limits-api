import { Elysia } from "elysia";
import { CodexAppServerError, CodexAppServerTimeoutError } from "./codexAppServerClient";
import type { GetAccountRateLimitsResponse } from "./codexAppServerTypes";

export type ReadRateLimits = () => Promise<GetAccountRateLimitsResponse>;

export type CreateAppOptions = {
    apiToken: string;
    readRateLimits: ReadRateLimits;
};

type ErrorResponse = {
    error: string;
    message?: string;
};

type MappedError = {
    status: 502 | 504;
    body: ErrorResponse;
};

/**
 * AuthorizationヘッダからBearerトークンだけを取り出します。
 */
function extractBearerToken(authorization: string | null): string | null {
    const prefix = "Bearer ";

    if (!authorization?.startsWith(prefix)) {
        return null;
    }

    const token = authorization.slice(prefix.length).trim();
    return token.length > 0 ? token : null;
}

/**
 * App Server側の失敗をHTTP APIのエラー形式へ変換します。
 */
function mapAppServerError(error: unknown): MappedError {
    if (error instanceof CodexAppServerTimeoutError) {
        return {
            status: 504,
            body: { error: "codex_app_server_timeout", message: error.message },
        };
    }

    if (error instanceof CodexAppServerError) {
        return {
            status: 502,
            body: { error: "codex_app_server_error", message: error.message },
        };
    }

    return {
        status: 502,
        body: { error: "codex_app_server_error", message: "Unexpected Codex App Server error" },
    };
}

/**
 * レートリミット取得だけを公開するElysiaアプリを作成します。
 */
export function createApp({ apiToken, readRateLimits }: CreateAppOptions) {
    const app = new Elysia();

    app.get("/api/codex-rate-limits", async ({ request, set }) => {
        const bearerToken = extractBearerToken(request.headers.get("authorization"));

        if (bearerToken !== apiToken) {
            set.status = 401;
            return { error: "unauthorized" } satisfies ErrorResponse;
        }

        try {
            const rateLimits = await readRateLimits();
            set.headers["Cache-Control"] = "no-store";
            return rateLimits;
        } catch (error) {
            const mappedError = mapAppServerError(error);
            set.status = mappedError.status;
            return mappedError.body;
        }
    });

    return app;
}
