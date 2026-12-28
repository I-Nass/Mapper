export type ClientProfileId = "mapper" | "desktop-chromium" | "android-phone" | "iphone-safari-like";

export interface ClientProfile {
  id: ClientProfileId;
  label: string;
  userAgent: string;
  context: Record<string, unknown>;
  note: string;
}

const profiles: Record<ClientProfileId, ClientProfile> = {
  mapper: {
    id: "mapper", label: "Mapper HTTP client", userAgent: "Mapper/0.1 (authorized reconnaissance)", context: {},
    note: "Mapper request headers; no browser profile emulation.",
  },
  "desktop-chromium": {
    id: "desktop-chromium", label: "Chromium desktop", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    context: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, locale: "en-US" },
    note: "Chromium desktop context with desktop viewport and locale. OS-specific APIs are not changed.",
  },
  "android-phone": {
    id: "android-phone", label: "Chromium Android phone", userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    context: { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true, locale: "en-US" },
    note: "Chromium mobile context with a phone viewport, touch, and mobile signals. It is not a physical Android device.",
  },
  "iphone-safari-like": {
    id: "iphone-safari-like", label: "iPhone-sized Chromium (Safari-like UA)", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    context: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: "en-US" },
    note: "Chromium engine with iPhone-sized viewport/touch and a Safari-like User-Agent. This is not WebKit or physical iOS.",
  },
};

export function getClientProfile(id: string | undefined): ClientProfile {
  return id && id in profiles ? profiles[id as ClientProfileId] : profiles.mapper;
}

export function listClientProfiles(): ClientProfile[] {
  return Object.values(profiles);
}
