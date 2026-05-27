import type { Config } from "prettier";

const config: Config = {
    overrides: [
        {
            files: ["*.ts", "*.tsx", "*.js", "*.mjs", "*.jsx"],
            options: { parser: "typescript" },
        },
    ],
    // フォーマット設定
    tabWidth: 4,
    printWidth: 120,
    endOfLine: "lf",
};

export default config;
