import { APP_NAME } from "@/lib/app-name";

/*
 * Bütün e-postaların ortak görünümü. E-posta programları modern CSS'i desteklemediği için
 * tablo ve satır içi stil kullanılır; renkler app/ui.css ile aynıdır.
 */

export type EmailContent = {
  title: string;
  /** Hesabı olmayan kişiye yazılırken boş kalır. */
  name?: string;
  text: string;
  /** Düğmenin altındaki küçük açıklama. */
  note: string;
  /** Ayrıntı tablosu, ör. cihaz ve saat. */
  details?: [label: string, value: string][];
  /** Güvenlik uyarılarında üst şerit kırmızı olur. */
  warning?: boolean;
} & ({ button: string; url: string } | { code: string });

/** E-posta bir müşteri sitesi adına gidiyorsa o sitenin görünümü. */
export type EmailBrand = { name: string; color: string | null; logo: string | null };

const FONT = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character] ?? character);
}

export function emailHtml(content: EmailContent, siteUrl: string, brand?: EmailBrand) {
  const { title, name, text, note, details = [], warning = false } = content;
  const site = escapeHtml(siteUrl);
  const green = brand?.color ?? "#17713f";
  const headerColor = brand?.color ?? "#0f3d26";
  const logo = brand ? brand.logo && escapeHtml(brand.logo) : `${site}/apple-icon.png`;

  const detailRows = details.map(([label, value]) => `
              <tr>
                <td style="${FONT};padding:10px 16px;font-size:14px;color:#55635b;white-space:nowrap">${escapeHtml(label)}</td>
                <td style="${FONT};padding:10px 16px;font-size:14px;color:#16211b;font-weight:600;text-align:right">${escapeHtml(value)}</td>
              </tr>`).join("");

  let main: string;
  let footer = "";
  if ("code" in content) {
    main = `          <p style="font-family:Consolas,Menlo,monospace;margin:0;padding:20px;background:#eef4f0;border-radius:8px;font-size:32px;line-height:1.25;font-weight:700;letter-spacing:8px;text-align:center;color:#0f3d26">${escapeHtml(content.code)}</p>`;
  } else {
    const url = escapeHtml(content.url);
    main = `          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td style="background:${green};border-radius:8px">
              <a href="${url}" style="${FONT};display:inline-block;padding:14px 28px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none">${escapeHtml(content.button)}</a>
            </td>
          </tr></table>`;
    footer = `        <tr><td style="padding:20px 32px;border-top:1px solid #dfe7e2">
          <p style="${FONT};margin:0;font-size:12px;line-height:1.6;color:#55635b">Düğme çalışmazsa bu adresi tarayıcına yapıştır:<br>
            <a href="${url}" style="color:${green};word-break:break-all">${url}</a></p>
        </td></tr>
`;
  }

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background:#eef4f0">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(text)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef4f0">
    <tr><td align="center" style="padding:32px 12px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
${brand ? "" : `        <tr><td style="background:#0f3d26;font-size:0;line-height:0">
          <img src="${site}/email-header.jpg" width="560" alt="" style="display:block;width:100%;height:auto;border:0">
        </td></tr>
`}        <tr><td style="background:${headerColor};padding:16px 32px;border-bottom:4px solid ${warning ? "#c3272b" : green}">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
${logo ? `            <td style="padding-right:10px"><img src="${logo}" height="28" alt="" style="display:block;border:0;border-radius:7px"></td>
` : ""}            <td style="${FONT};font-size:18px;font-weight:700;color:#ffffff">${escapeHtml(brand?.name ?? APP_NAME)}</td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:32px">
          <h1 style="${FONT};margin:0 0 16px;font-size:24px;line-height:1.25;color:${warning ? "#c3272b" : "#16211b"}">${escapeHtml(title)}</h1>
          <p style="${FONT};margin:0 0 8px;font-size:16px;line-height:1.6;color:#16211b">Merhaba${name ? ` ${escapeHtml(name)}` : ""},</p>
          <p style="${FONT};margin:0 0 24px;font-size:16px;line-height:1.6;color:#16211b">${escapeHtml(text)}</p>${details.length > 0 ? `
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;background:#eef4f0;border-radius:8px">${detailRows}
          </table>` : ""}
${main}
          <p style="${FONT};margin:24px 0 0;font-size:14px;line-height:1.6;color:#55635b">${escapeHtml(note)}</p>
        </td></tr>
${footer}      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/** HTML göstermeyen programlar için; spam puanını da düşürür. */
export function emailText(content: EmailContent) {
  const { title, name, text, note, details = [] } = content;
  const main = "code" in content ? content.code : `${content.button}: ${content.url}`;
  return [title, name ? `Merhaba ${name},` : "Merhaba,", text, details.map(([label, value]) => `${label}: ${value}`).join("\n"), main, note]
    .filter(Boolean)
    .join("\n\n");
}
