const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="204" height="46" viewBox="0 0 204 46" fill="none">' +
  '<defs><linearGradient id="g" x1="0" y1="0" x2="46" y2="46" gradientUnits="userSpaceOnUse">' +
  '<stop offset="0%" stop-color="#0A68FF"/><stop offset="100%" stop-color="#4F46E5"/>' +
  '</linearGradient></defs>' +
  '<rect x="2" y="5" width="36" height="36" rx="10" fill="url(#g)"/>' +
  '<path d="M12 16h16v3.5h-6v12h-4v-12h-6V16z" fill="#fff"/>' +
  '<text x="48" y="31" font-family="Inter,system-ui,-apple-system,sans-serif" font-size="25" font-weight="900" letter-spacing="-0.04em" fill="#0F172A">taca</text>' +
  '<circle cx="114" cy="28" r="3" fill="#0A68FF"/></svg>';

const tacaLogo = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export default tacaLogo;
