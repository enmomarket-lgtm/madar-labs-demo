// The screens' HTTP client is written for a browser built by Vite. The contract test runs it in Node,
// so the few things it expects from a browser are declared here (and provided by the test, or absent).
interface ImportMetaEnv { readonly BASE_URL: string }
interface ImportMeta { readonly env: ImportMetaEnv }
declare const window: { dispatchEvent(event: Event): boolean; addEventListener?(kind: string, fn: () => void, options?: object): void };
