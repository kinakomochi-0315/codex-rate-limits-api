export type RequestId = string | number;

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type ClientNotification = { method: "initialized" };

type InitializeCapabilities = {
    experimentalApi: boolean;
    requestAttestation: boolean;
    optOutNotificationMethods?: string[] | null;
};

type InitializeParams = {
    clientInfo: {
        name: string;
        title: string | null;
        version: string;
    };
    capabilities: InitializeCapabilities | null;
};

/**
 * このAPIが実際に送信するCodex App Serverリクエストだけを定義します。
 */
export type ClientRequest =
    | {
          method: "initialize";
          id: RequestId;
          params: InitializeParams;
      }
    | {
          method: "account/rateLimits/read";
          id: RequestId;
          params: undefined;
      };

export type RateLimitWindow = {
    usedPercent: number;
    windowDurationMins: number | null;
    resetsAt: number | null;
};

export type CreditsSnapshot = {
    hasCredits: boolean;
    unlimited: boolean;
    balance: string | null;
};

export type RateLimitSnapshot = {
    limitId: string | null;
    limitName: string | null;
    primary: RateLimitWindow | null;
    secondary: RateLimitWindow | null;
    credits: CreditsSnapshot | null;
    planType: string | null;
    rateLimitReachedType: string | null;
};

/**
 * `account/rateLimits/read` のresultとして返るレートリミット情報です。
 */
export type GetAccountRateLimitsResponse = {
    rateLimits: RateLimitSnapshot;
    rateLimitsByLimitId: Record<string, RateLimitSnapshot | undefined> | null;
};
