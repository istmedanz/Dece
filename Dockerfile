FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY server ./server
COPY www ./www
ENV PORT=3000 DB_FILE=/data/obrolin.db
VOLUME ["/data"]
EXPOSE 3000
CMD ["node", "server/index.js"]
