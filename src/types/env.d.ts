declare namespace NodeJS {
  interface ProcessEnv {
    readonly ELECTRON_RENDERER_URL?: string;
  }
}

declare module '*.sql?raw' {
  const content: string;
  export default content;
}
