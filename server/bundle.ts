// Cloudflare-only PDF and OG renderers are optional. Keep their Workers
// dependencies out of the Node bundle.
await Bun.build({
  entrypoints: ['server/workers.ts'],
  target: 'node',
  outdir: 'server',
  naming: 'workers.mjs',
  plugins: [
    {
      name: 'optional-renderers',
      setup(build) {
        build.onLoad({ filter: /\/lib\/(og-render|pdf-render)\.ts$/ }, () => ({
          loader: 'js',
          contents: `export function renderPdf(){throw Error('Browser rendering unavailable')}
   export const renderOgPng=renderPdf`,
        }))
      },
    },
  ],
})
