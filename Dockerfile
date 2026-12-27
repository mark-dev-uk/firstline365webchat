FROM node:22-alpine

WORKDIR /app

# Copy package definition and server code
COPY package.json ./
COPY server.mjs ./
COPY public/ ./public/

# Environment variables
ENV PORT=8080
ENV NODE_ENV=production

EXPOSE 8080

CMD ["node", "server.mjs"]