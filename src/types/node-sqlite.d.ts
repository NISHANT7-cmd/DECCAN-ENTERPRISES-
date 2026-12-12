declare module 'node:sqlite' {
  export type SQLInputValue = null | number | bigint | string | Uint8Array;

  export interface StatementSync {
    run(...namedParameters: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
    get(...namedParameters: unknown[]): Record<string, unknown> | undefined;
    all(...namedParameters: unknown[]): Array<Record<string, unknown>>;
  }

  export class DatabaseSync {
    constructor(location: string, options?: { open?: boolean; readOnly?: boolean });
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }
}
