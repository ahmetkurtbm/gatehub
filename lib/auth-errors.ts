/** Kimlik kütüphanesinin İngilizce hatalarının Türkçe karşılıkları. */
const messages: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "E-posta veya parola hatalı.",
  INVALID_PASSWORD: "Parola hatalı.",
  EMAIL_NOT_VERIFIED: "Önce e-posta adresini doğrula. Doğrulama bağlantısını e-postana gönderdik.",
  USER_ALREADY_EXISTS: "Bu e-posta adresiyle bir hesap zaten var.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Bu e-posta adresiyle bir hesap zaten var.",
  INVALID_TOKEN: "Bağlantı geçersiz veya süresi dolmuş. Yeni bir bağlantı iste.",
  INVALID_CODE: "Kod hatalı veya süresi dolmuş.",
  INVALID_OTP: "Kod hatalı veya süresi dolmuş.",
  OTP_EXPIRED: "Kodun süresi dolmuş. Yeni kod iste.",
  TOO_MANY_ATTEMPTS: "Bu kod çok kez yanlış girildi. Yeni kod iste.",
  INVALID_BACKUP_CODE: "Yedek kod hatalı veya daha önce kullanılmış.",
  INVALID_TWO_FACTOR_COOKIE: "Doğrulama süresi doldu. Yeniden giriş yap.",
  SESSION_EXPIRED: "Oturumunun süresi doldu. Yeniden giriş yap.",
};

type AuthError = { code?: string; status?: number; message?: string };

/** Listede olmayan hatalarda sunucunun mesajı, o da yoksa `fallback` gösterilir. */
export function authErrorMessage(error: AuthError, fallback: string) {
  if (error.code && error.code in messages) return messages[error.code];
  if (error.status === 429 && (!error.message || error.message.startsWith("Too many"))) {
    return "Çok fazla deneme yaptın. Biraz bekleyip tekrar dene.";
  }
  return error.message || fallback;
}

const socialErrors: Record<string, string> = {
  account_not_linked: "Bu e-posta adresiyle bir hesap zaten var. Önce o hesapla gir, sonra Hesap ve güvenlik sayfasından bağla.",
  "email_doesn't_match": "Bağlamak istediğin hesabın e-postası bu hesabınkinden farklı.",
  account_already_linked_to_different_user: "Bu hesap başka bir kullanıcıya bağlı.",
  email_not_found: "Hesabında kullanılabilir bir e-posta adresi yok.",
  access_denied: "Giriş izni verilmedi.",
};

/** Google/GitHub dönüşündeki `?error=` kodu. Kod adresten geldiği için kendisi hiçbir zaman ekrana yazılmaz. */
export function socialErrorMessage(code: string | null) {
  if (!code) return null;
  return Object.hasOwn(socialErrors, code) ? socialErrors[code] : "İşlem tamamlanamadı. Tekrar dene.";
}
