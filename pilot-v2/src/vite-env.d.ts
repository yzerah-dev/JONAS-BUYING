/// <reference types="vite/client" />
declare const __PILOT_PREVIEW__: boolean;
declare module '*.sql?raw' {
  const sql: string;
  export default sql;
}
