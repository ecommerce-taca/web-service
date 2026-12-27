# ---------- Build: bundle shell + 3 remote (buyer/seller/admin) thành file tĩnh ----------
FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/shell/package.json apps/shell/package.json
COPY apps/buyer/package.json apps/buyer/package.json
COPY apps/seller/package.json apps/seller/package.json
COPY apps/admin/package.json apps/admin/package.json
COPY apps/landing/package.json apps/landing/package.json
COPY shared/ui-components/package.json shared/ui-components/package.json
RUN npm ci

COPY apps/ apps/
COPY shared/ shared/

ARG VITE_GOOGLE_CLIENT_ID=""
ARG VITE_API_URL=/api/v1
ARG VITE_USE_MOCK=false
ARG VITE_WS_URL=""

# Mọi URL đều tương đối (cùng origin) → image dùng được cho bất kỳ domain nào đứng sau API Gateway.
#   /                    → shell
#   /remotes/<app>/      → remote, remoteEntry tại /remotes/<app>/assets/remoteEntry.js
#   /api/v1, /ws/...     → API Gateway (Kong), cùng origin nên không cần CORS
ENV VITE_API_URL=$VITE_API_URL \
    VITE_USE_MOCK=$VITE_USE_MOCK \
    VITE_WS_URL=$VITE_WS_URL \
    VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID \
    VITE_REMOTE_BUYER_URL=/remotes/buyer/assets/remoteEntry.js \
    VITE_REMOTE_SELLER_URL=/remotes/seller/assets/remoteEntry.js \
    VITE_REMOTE_ADMIN_URL=/remotes/admin/assets/remoteEntry.js

RUN VITE_BASE=/remotes/buyer/ npm run build -w @taca/buyer \
 && VITE_BASE=/remotes/seller/ npm run build -w @taca/seller \
 && VITE_BASE=/remotes/admin/ npm run build -w @taca/admin \
 && VITE_BASE=/landing/ VITE_STORE_URL=/ npm run build -w @taca/landing \
 && npm run build -w @taca/shell

# ---------- Runtime: nginx không chạy bằng root ----------
FROM nginxinc/nginx-unprivileged:1.27-alpine

COPY deploy/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/shell/dist /usr/share/nginx/html
COPY --from=build /app/apps/buyer/dist /usr/share/nginx/html/remotes/buyer
COPY --from=build /app/apps/seller/dist /usr/share/nginx/html/remotes/seller
COPY --from=build /app/apps/admin/dist /usr/share/nginx/html/remotes/admin
COPY --from=build /app/apps/landing/dist /usr/share/nginx/html/landing

EXPOSE 8080
