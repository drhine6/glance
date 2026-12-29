set -eu
(cd packages/api && for target in annotate db themes install whatsnew; do bun run "build:$target"; done)
bun server/bundle.ts
bun run build:web
# The production policy comes from vercel.json. Omit the local host template.
unlink packages/web/dist/_headers
