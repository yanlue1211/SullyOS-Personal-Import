// The screenshot renderer uses its local package; KaTeX 0.16.11 has no bundled declarations.
declare module 'katex' {
    const katex: { renderToString(latex: string, options?: Record<string, unknown>): string };
    export default katex;
}
