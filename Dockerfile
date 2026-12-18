# ---------- 阶段一：编译 Rust 雷达 ----------
FROM rust:1-slim-bookworm AS radar-build
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY radar/Cargo.toml radar/Cargo.lock* ./
COPY radar/src ./src
RUN cargo build --release
RUN mkdir -p /out && cp target/release/nest-radar /out/nest-radar

# ---------- 阶段二：运行环境 ----------
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    TZ=Asia/Shanghai \
    HOST=0.0.0.0 \
    PORT=8787 \
    NEST_DATA_DIR=/app/data
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates tzdata \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY public ./public
COPY --from=radar-build /out/nest-radar /app/radar/bin/nest-radar
RUN chmod +x /app/radar/bin/nest-radar && mkdir -p /app/data
EXPOSE 8787
VOLUME ["/app/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]