/** Hesapla giriş yapılabilen dış servisler. Yenisini eklemek için: buraya, lib/auth.ts'e ve SocialIcon'a. */
export const SOCIAL_NAMES = { google: "Google", github: "GitHub" } as const;

export type SocialProvider = keyof typeof SOCIAL_NAMES;

export const SOCIAL_PROVIDERS = Object.keys(SOCIAL_NAMES) as SocialProvider[];
