# syntax=docker/dockerfile:1
# ---------- 阶段一：构建 React 静态资源 ----------
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
# 使用国内镜像源加速依赖安装
RUN npm ci --no-audit --no-fund --registry=https://registry.npmmirror.com

COPY . .
RUN npm run build

# ---------- 阶段二：Nginx 托管静态资源并反向代理 /api ----------
FROM nginx:1.27-alpine

RUN rm -rf /usr/share/nginx/html/*
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=5 \
    CMD wget -qO- http://127.0.0.1/ > /dev/null || exit 1

CMD ["nginx", "-g", "daemon off;"]
