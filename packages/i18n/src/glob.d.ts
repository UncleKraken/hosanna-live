// Vite (web build) and Vitest (tests) provide import.meta.glob. Declared here so
// `tsc -b` type-checks this package without pulling in vite/client types.
interface ImportMeta {
  glob<T>(pattern: string, options: { eager: true; import: 'default' }): Record<string, T>;
}
