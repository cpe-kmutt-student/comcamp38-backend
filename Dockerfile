FROM node:24-slim
# Prisma ต้องใช้ openssl
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# generate ไม่ต่อ database แต่ prisma.config.ts ต้องมีค่านี้
RUN DATABASE_URL=postgresql://build npx prisma generate && npm run build
USER node
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main"]
