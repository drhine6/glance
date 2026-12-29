set -eu
(cd packages/api && for target in annotate db themes install whatsnew; do bun run "build:$target"; done)
bun server/bundle.ts
bun run build:web
