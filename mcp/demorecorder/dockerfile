FROM node:20-alpine

# ffmpeg + gifsicle for conversions
RUN apk add --no-cache ffmpeg gifsicle

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci || npm install
COPY tsconfig.json ./tsconfig.json
COPY src ./src
RUN npm run build

ENTRYPOINT ["node", "dist/index.js"]
