import "server-only";

import nodemailer from "nodemailer";
import { APP_NAME } from "@/lib/app-name";
import { isDemoMode } from "@/lib/db";
import { deviceName } from "@/lib/device-name";
import { emailHtml, emailText, type EmailBrand, type EmailContent } from "@/lib/email-template";
import { logoUrl, requestSite, type Site } from "@/lib/sites";

const siteUrl = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";

function brandOf(site: Site): EmailBrand {
  const logo = logoUrl(site);
  return { name: site.name, color: site.color, logo: logo && siteUrl + logo };
}

/** Yalnızca adres kısmı: "auth <a@b.c>" → "a@b.c". */
const addressOf = (from: string) => from.match(/<([^<>]+)>\s*$/)?.[1] ?? from;

/** Bir sitenin giriş sayfasından istenen e-posta o sitenin adıyla ve renkleriyle gider. */
async function sendEmail(to: string, content: EmailContent, knownSite?: Site) {
  // The demo has no mail service; verification is switched off there instead.
  if (isDemoMode()) return;
  const gmailUser = process.env.GMAIL_USER;
  const gmailAppPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;

  const subject = content.title;
  const site = knownSite ?? await requestSite();
  const html = emailHtml(content, siteUrl, site ? brandOf(site) : undefined);
  const text = emailText(content);

  if (gmailUser && gmailAppPassword) {
    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: gmailUser, pass: gmailAppPassword },
    });

    await transporter.sendMail({
      from: site
        ? { name: site.name, address: addressOf(process.env.GMAIL_FROM ?? gmailUser) }
        : process.env.GMAIL_FROM ?? `${APP_NAME} <${gmailUser}>`,
      to,
      subject,
      html,
      text,
    });
    return;
  }

  if (!apiKey || !from) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Gmail SMTP veya Resend e-posta servisi yapılandırılmalıdır.");
    }
    console.info(`[e-posta önizleme] ${subject}: ${"code" in content ? content.code : content.url}`);
    return;
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: site ? `"${site.name}" <${addressOf(from)}>` : from,
      to: [to],
      subject,
      html,
      text,
    }),
  });

  if (!response.ok) {
    throw new Error(`E-posta gönderilemedi (${response.status}).`);
  }
}

export function sendVerificationEmail(email: string, name: string, url: string) {
  return sendEmail(email, {
    title: "E-posta adresini doğrula",
    name,
    text: "Hesabını kullanmaya başlamak için e-posta adresinin sana ait olduğunu doğrula.",
    button: "E-postamı doğrula",
    url,
    note: "Bağlantı 1 saat geçerlidir. Bu hesabı sen açmadıysan bu e-postayı yok sayabilirsin.",
  });
}

export function sendPasswordResetEmail(email: string, name: string, url: string) {
  return sendEmail(email, {
    title: "Parolanı sıfırla",
    name,
    text: "Parolanı sıfırlamak için bir istek aldık. Aşağıdaki düğmeyle yeni parolanı belirleyebilirsin.",
    button: "Yeni parola belirle",
    url,
    note: "Bağlantı 1 saat geçerlidir. Bu isteği sen yapmadıysan bir şey yapmana gerek yok, parolan değişmez.",
  });
}

export function sendLoginCode(email: string, name: string, code: string) {
  return sendEmail(email, {
    title: "Giriş kodun",
    name,
    text: "Giriş yapmak için bu kodu giriş sayfasına yaz.",
    code,
    note: "Kod 10 dakika geçerlidir ve bir kez kullanılır. Kodu kimseyle paylaşma. Girmeye çalışan sen değilsen bu e-postayı yok sayabilirsin.",
  });
}

export function sendNewDeviceAlert(email: string, name: string, userAgent?: string | null) {
  return sendEmail(email, {
    title: "Yeni bir cihazdan giriş yapıldı",
    name,
    text: "Hesabına daha önce kullanmadığın bir cihazdan veya ağdan giriş yapıldı.",
    details: [
      ["Cihaz", deviceName(userAgent)],
      ["Saat", new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "long", timeStyle: "short" })],
    ],
    button: "Oturumları incele",
    url: `${siteUrl}/account#sessions`,
    note: "Bu sensen bir şey yapmana gerek yok. Sen değilsen o oturumu hemen kapat ve parolanı değiştir.",
    warning: true,
  });
}

export function sendSiteInvite(email: string, site: Site) {
  return sendEmail(email, {
    title: `${site.name} sitesine davet edildin`,
    text: "Bu e-posta adresiyle siteye girebilirsin. Hesabın yoksa giriş sayfasından aynı adresle kayıt ol ve doğrulama bağlantısını kayıt olduğun tarayıcıda aç.",
    button: "Siteyi aç",
    url: site.url,
    note: "Bu daveti beklemiyorsan bir şey yapmana gerek yok.",
  }, site);
}
