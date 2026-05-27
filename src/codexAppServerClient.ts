import { spawn } from "node:child_process";
import type {
    ClientNotification,
    ClientRequest,
    GetAccountRateLimitsResponse,
    JsonValue,
    RequestId,
} from "./codexAppServerTypes";

type JsonRpcResponse = {
    id?: RequestId;
    result?: JsonValue;
    error?: {
        code?: number;
        message?: string;
        data?: JsonValue;
    };
};

type JsonRpcServerRequest = {
    id?: RequestId;
    method?: string;
    params?: JsonValue;
};

type PendingRequest = {
    resolve: (value: JsonValue | undefined) => void;
    reject: (error: Error) => void;
};

export type CodexAppServerClientOptions = {
    codexBin?: string;
    timeoutMs?: number;
};

export class CodexAppServerError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "CodexAppServerError";
    }
}

export class CodexAppServerTimeoutError extends CodexAppServerError {
    constructor(message: string) {
        super(message);
        this.name = "CodexAppServerTimeoutError";
    }
}

/**
 * Codex App Serverをリクエスト単位で起動し、レートリミット取得RPCだけを呼び出します。
 */
export class CodexAppServerClient {
    private readonly codexBin: string;
    private readonly timeoutMs: number;

    constructor({ codexBin = "codex", timeoutMs = 15_000 }: CodexAppServerClientOptions = {}) {
        this.codexBin = codexBin;
        this.timeoutMs = timeoutMs;
    }

    /**
     * App Serverの `account/rateLimits/read` のresultをそのまま返します。
     */
    async readRateLimits(): Promise<GetAccountRateLimitsResponse> {
        return new Promise<GetAccountRateLimitsResponse>((resolve, reject) => {
            const child = spawn(this.codexBin, ["app-server", "--listen", "stdio://"], {
                stdio: ["pipe", "pipe", "pipe"],
            });

            let nextRequestId = 1;
            let stdoutBuffer = "";
            let stderrBuffer = "";
            let finished = false;
            const pendingRequests = new Map<RequestId, PendingRequest>();

            const timeout = setTimeout(() => {
                finish(new CodexAppServerTimeoutError("Codex App Server request timed out"));
            }, this.timeoutMs);

            /**
             * 終了時は未解決のRPCと子プロセスをまとめて片付けます。
             */
            const finish = (error?: Error, result?: GetAccountRateLimitsResponse) => {
                if (finished) {
                    return;
                }

                finished = true;
                clearTimeout(timeout);

                for (const pending of pendingRequests.values()) {
                    pending.reject(error ?? new CodexAppServerError("Codex App Server process closed"));
                }
                pendingRequests.clear();

                child.stdin.end();
                if (!child.killed) {
                    child.kill("SIGTERM");
                }

                if (error) {
                    reject(error);
                    return;
                }

                resolve(result as GetAccountRateLimitsResponse);
            };

            /**
             * App Serverへ1行JSONとしてRPCメッセージを送信します。
             */
            const writeMessage = (message: ClientRequest | ClientNotification | JsonRpcResponse) => {
                child.stdin.write(`${JSON.stringify(message)}\n`);
            };

            const sendRequest = (request: Omit<ClientRequest, "id">): Promise<JsonValue | undefined> => {
                const id = nextRequestId++;
                const message = { ...request, id } as ClientRequest;

                return new Promise<JsonValue | undefined>((requestResolve, requestReject) => {
                    pendingRequests.set(id, {
                        resolve: requestResolve,
                        reject: requestReject,
                    });
                    writeMessage(message);
                });
            };

            /**
             * stdoutはJSONLなので、チャンクを行単位に戻してから処理します。
             */
            const handleStdoutChunk = (chunk: Buffer) => {
                stdoutBuffer += chunk.toString("utf8");

                let newlineIndex = stdoutBuffer.indexOf("\n");
                while (newlineIndex >= 0) {
                    const line = stdoutBuffer.slice(0, newlineIndex).trim();
                    stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);

                    if (line.length > 0) {
                        handleMessage(line);
                    }

                    newlineIndex = stdoutBuffer.indexOf("\n");
                }
            };

            const handleMessage = (line: string) => {
                let message: JsonRpcResponse & JsonRpcServerRequest;

                try {
                    message = JSON.parse(line);
                } catch (error) {
                    finish(new CodexAppServerError(`Invalid JSON from Codex App Server: ${String(error)}`));
                    return;
                }

                if (typeof message.method === "string" && message.id !== undefined) {
                    writeMessage({
                        id: message.id,
                        error: {
                            code: -32601,
                            message: "Method not found",
                        },
                    });
                    return;
                }

                if (message.id === undefined) {
                    return;
                }

                const pending = pendingRequests.get(message.id);
                if (!pending) {
                    return;
                }

                pendingRequests.delete(message.id);

                if (message.error) {
                    pending.reject(
                        new CodexAppServerError(
                            message.error.message ?? `Codex App Server JSON-RPC error: ${message.error.code}`,
                        ),
                    );
                    return;
                }

                pending.resolve(message.result);
            };

            child.stdout.on("data", handleStdoutChunk);
            child.stderr.on("data", (chunk: Buffer) => {
                stderrBuffer += chunk.toString("utf8");
            });
            child.on("error", (error) => {
                finish(new CodexAppServerError(`Failed to start Codex App Server: ${error.message}`));
            });
            child.on("exit", (code, signal) => {
                if (!finished) {
                    const detail = stderrBuffer.trim();
                    const suffix = detail ? `: ${detail}` : "";
                    finish(new CodexAppServerError(`Codex App Server exited with code ${code ?? signal}${suffix}`));
                }
            });

            /**
             * App Serverの初期化後、目的のレートリミットRPCだけを呼び出します。
             */
            void (async () => {
                try {
                    await sendRequest({
                        method: "initialize",
                        params: {
                            clientInfo: {
                                name: "codex-rate-limits-api",
                                title: "Codex Rate Limits API",
                                version: "1.0.50",
                            },
                            capabilities: {
                                experimentalApi: false,
                                requestAttestation: false,
                            },
                        },
                    });

                    writeMessage({ method: "initialized" });

                    const rateLimits = await sendRequest({
                        method: "account/rateLimits/read",
                        params: undefined,
                    });

                    finish(undefined, rateLimits as GetAccountRateLimitsResponse);
                } catch (error) {
                    finish(error instanceof Error ? error : new CodexAppServerError(String(error)));
                }
            })();
        });
    }
}
