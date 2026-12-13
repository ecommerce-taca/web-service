# Taca Ecommerce — Mobile App (`mobile/`)

Ứng dụng di động dành cho Người mua (Buyer) của hệ thống **Taca Ecommerce**, phát triển bằng **React Native + Expo Router + NativeWind v4**, dùng chung Design Tokens và pure utils với Web Monorepo.

## Cài đặt & Chạy phát triển

```bash
cd mobile
npm install
cp .env.example .env
```

Chỉnh `EXPO_PUBLIC_API_URL` trong `mobile/.env` theo môi trường của bạn (mặc định trỏ qua local API Gateway proxy cổng `8090`):
- **Android Emulator:** `http://10.0.2.2:8090/api/v1`
- **iOS Simulator / Web Preview:** `http://localhost:8090/api/v1`
- **Điện thoại thật (cùng Wi-Fi LAN):** `http://<IP-LAN-MAY-TINH>:8090/api/v1`
- **Khi có server HTTPS / Cloudflare Tunnel:** `https://<domain>/api/v1`

Chạy ứng dụng:

```bash
npm start          # Mở Expo Dev Tools (quét QR bằng Expo Go)
npm run android    # Chạy trên Android Emulator
npm run ios        # Chạy trên iOS Simulator (macOS)
npm run lint       # Kiểm tra ESLint
```

## Build bản cài đặt Android APK (Demo / Bảo vệ đồ án)

```bash
npx eas build -p android --profile preview
```
