import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CodexAppServerClient, CodexAppServerError, CodexAppServerTimeoutError } from "./codexAppServerClient";
import type { GetAccountRateLimitsResponse } from "./codexAppServerTypes";

const tempDirs: string[] = [];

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

afterEach(async () => {
    await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
    tempDirs.length = 0;
});

async function createFakeCodex(script: string) {
    const tempDir = await mkdtemp(join(tmpdir(), "codex-app-server-client-"));
    const codexBin = join(tempDir, "codex");

    tempDirs.push(tempDir);
    await writeFile(codexBin, `#!/usr/bin/env bun\n${script}`, "utf8");
    await chmod(codexBin, 0o755);

    return codexBin;
}

describe("CodexAppServerClient", () => {
    test("initialize後にrateLimits RPCのresultを返す", async () => {
        const codexBin = await createFakeCodex(`
const rateLimitsResponse = ${JSON.stringify(rateLimitsResponse)};
let buffer = "";

function writeMessage(message) {
    process.stdout.write(JSON.stringify(message) + "\\n");
}

function handleMessage(message) {
    if (message.method === "initialize") {
        writeMessage({ id: message.id, result: {} });
        return;
    }

    if (message.method === "account/rateLimits/read") {
        writeMessage({ id: message.id, result: rateLimitsResponse });
    }
}

process.stdin.on("data", (chunk) => {
    buffer += chunk.toString("utf8");

    let newlineIndex = buffer.indexOf("\\n");
    while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);

        if (line.length > 0) {
            handleMessage(JSON.parse(line));
        }

        newlineIndex = buffer.indexOf("\\n");
    }
});
`);
        const client = new CodexAppServerClient({ codexBin, timeoutMs: 1_000 });

        const result = await client.readRateLimits();

        expect(result).toEqual(rateLimitsResponse);
    });

    test("App Serverが応答しない場合はタイムアウトエラーを投げる", async () => {
        const codexBin = await createFakeCodex("setInterval(() => undefined, 1_000);\n");
        const client = new CodexAppServerClient({ codexBin, timeoutMs: 20 });

        let error: unknown;
        try {
            await client.readRateLimits();
        } catch (caught) {
            error = caught;
        }

        expect(error).toBeInstanceOf(CodexAppServerTimeoutError);
    });

    test("App Serverが異常終了した場合はstderrを含むエラーを投げる", async () => {
        const codexBin = await createFakeCodex('console.error("upstream failed"); process.exit(7);\n');
        const client = new CodexAppServerClient({ codexBin, timeoutMs: 1_000 });

        let error: unknown;
        try {
            await client.readRateLimits();
        } catch (caught) {
            error = caught;
        }

        expect(error).toBeInstanceOf(CodexAppServerError);
        expect((error as Error).message).toContain("code 7");
        expect((error as Error).message).toContain("upstream failed");
    });
});
