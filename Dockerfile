FROM node:24-bookworm-slim
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY --chown=node:node . .
RUN mkdir -p /app/.repocausal/inbox && chown -R node:node /app/.repocausal
ENV NEXT_TELEMETRY_DISABLED=1
ENV REPOCAUSAL_INBOX_DIR=/app/.repocausal/inbox
RUN pnpm build
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["node","node_modules/next/dist/bin/next","start","--hostname","0.0.0.0"]
