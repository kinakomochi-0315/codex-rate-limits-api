import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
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

type OutboundMessage = ClientRequest | ClientNotification | JsonRpcResponse;
type WithoutRequestId<T> = T extends { id: RequestId } ? Omit<T, "id"> : never;
type ClientRequestWithoutId = WithoutRequestId<ClientRequest>;

export type CodexAppServerClientOptions = {
    codexBin?: string;
    timeoutMs?: number;
};

const CODEX_APP_SERVER_ARGS = ["app-server", "--listen", "stdio://"];
const DEFAULT_TIMEOUT_MS = 15_000;

const INITIALIZE_REQUEST = {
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
} satisfies ClientRequestWithoutId;

const INITIALIZED_NOTIFICATION = { method: "initialized" } satisfies ClientNotification;

const READ_RATE_LIMITS_REQUEST = {
    method: "account/rateLimits/read",
    params: undefined,
} satisfies ClientRequestWithoutId;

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

class CodexAppServerSession {
    private nextRequestId = 1;
    private stdoutBuffer = "";
    private stderrBuffer = "";
    private closed = false;
    private closeError: Error | undefined;
    private readonly pendingRequests = new Map<RequestId, PendingRequest>();
    private readonly timeout: ReturnType<typeof setTimeout>;

    constructor(
        private readonly child: ChildProcessWithoutNullStreams,
        timeoutMs: number,
    ) {
        this.timeout = setTimeout(() => {
            this.fail(new CodexAppServerTimeoutError("Codex App Server request timed out"));
        }, timeoutMs);

        child.stdout.on("data", (chunk: Buffer) => this.handleStdoutChunk(chunk));
        child.stderr.on("data", (chunk: Buffer) => {
            this.stderrBuffer += chunk.toString("utf8");
        });
        child.on("error", (error) => {
            this.fail(new CodexAppServerError(`Failed to start Codex App Server: ${error.message}`));
        });
        child.on("exit", (code, signal) => {
            if (!this.closed) {
                this.fail(this.createExitError(code, signal));
            }
        });
    }

    static start(codexBin: string, timeoutMs: number) {
        const child = spawn(codexBin, CODEX_APP_SERVER_ARGS, {
            stdio: ["pipe", "pipe", "pipe"],
        });

        return new CodexAppServerSession(child, timeoutMs);
    }

    request(request: ClientRequestWithoutId): Promise<JsonValue | undefined> {
        if (this.closed) {
            return Promise.reject(this.closeError ?? new CodexAppServerError("Codex App Server process is closed"));
        }

        const id = this.nextRequestId++;
        const message = { ...request, id } as ClientRequest;

        return new Promise<JsonValue | undefined>((resolve, reject) => {
            this.pendingRequests.set(id, { resolve, reject });

            try {
                this.writeMessage(message);
            } catch (error) {
                this.pendingRequests.delete(id);
                reject(error instanceof Error ? error : new CodexAppServerError(String(error)));
            }
        });
    }

    notify(notification: ClientNotification) {
        this.writeMessage(notification);
    }

    close() {
        if (this.closed) {
            return;
        }

        this.closed = true;
        this.cleanup();
        this.rejectPending(new CodexAppServerError("Codex App Server process closed"));
    }

    private handleStdoutChunk(chunk: Buffer) {
        this.stdoutBuffer += chunk.toString("utf8");

        let newlineIndex = this.stdoutBuffer.indexOf("\n");
        while (newlineIndex >= 0) {
            const line = this.stdoutBuffer.slice(0, newlineIndex).trim();
            this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1);

            if (line.length > 0) {
                this.handleMessage(line);
            }

            newlineIndex = this.stdoutBuffer.indexOf("\n");
        }
    }

    private handleMessage(line: string) {
        let message: JsonRpcResponse & JsonRpcServerRequest;

        try {
            message = JSON.parse(line);
        } catch (error) {
            this.fail(new CodexAppServerError(`Invalid JSON from Codex App Server: ${String(error)}`));
            return;
        }

        if (typeof message.method === "string" && message.id !== undefined) {
            this.writeMethodNotFound(message.id);
            return;
        }

        if (message.id === undefined) {
            return;
        }

        const pending = this.pendingRequests.get(message.id);
        if (!pending) {
            return;
        }

        this.pendingRequests.delete(message.id);

        if (message.error) {
            pending.reject(
                new CodexAppServerError(
                    message.error.message ?? `Codex App Server JSON-RPC error: ${message.error.code}`,
                ),
            );
            return;
        }

        pending.resolve(message.result);
    }

    private writeMethodNotFound(id: RequestId) {
        this.writeMessage({
            id,
            error: {
                code: -32601,
                message: "Method not found",
            },
        });
    }

    private writeMessage(message: OutboundMessage) {
        if (this.closed) {
            throw this.closeError ?? new CodexAppServerError("Codex App Server process is closed");
        }

        this.child.stdin.write(`${JSON.stringify(message)}\n`);
    }

    private fail(error: Error) {
        if (this.closed) {
            return;
        }

        this.closed = true;
        this.closeError = error;
        this.cleanup();
        this.rejectPending(error);
    }

    private cleanup() {
        clearTimeout(this.timeout);
        this.child.stdin.end();

        if (!this.child.killed) {
            this.child.kill("SIGTERM");
        }
    }

    private rejectPending(error: Error) {
        for (const pending of this.pendingRequests.values()) {
            pending.reject(error);
        }

        this.pendingRequests.clear();
    }

    private createExitError(code: number | null, signal: NodeJS.Signals | null) {
        const detail = this.stderrBuffer.trim();
        const suffix = detail ? `: ${detail}` : "";

        return new CodexAppServerError(`Codex App Server exited with code ${code ?? signal}${suffix}`);
    }
}

function asError(error: unknown) {
    return error instanceof Error ? error : new CodexAppServerError(String(error));
}

/**
 * Codex App Serverをリクエスト単位で起動し、レートリミット取得RPCだけを呼び出します。
 */
export class CodexAppServerClient {
    private readonly codexBin: string;
    private readonly timeoutMs: number;

    constructor({ codexBin = "codex", timeoutMs = DEFAULT_TIMEOUT_MS }: CodexAppServerClientOptions = {}) {
        this.codexBin = codexBin;
        this.timeoutMs = timeoutMs;
    }

    /**
     * App Serverの `account/rateLimits/read` のresultをそのまま返します。
     */
    async readRateLimits(): Promise<GetAccountRateLimitsResponse> {
        const session = CodexAppServerSession.start(this.codexBin, this.timeoutMs);

        try {
            await session.request(INITIALIZE_REQUEST);
            session.notify(INITIALIZED_NOTIFICATION);

            const rateLimits = await session.request(READ_RATE_LIMITS_REQUEST);
            return rateLimits as GetAccountRateLimitsResponse;
        } catch (error) {
            throw asError(error);
        } finally {
            session.close();
        }
    }
}
