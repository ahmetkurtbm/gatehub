/** Tarayıcı kimliğinden okunur cihaz adı, ör. "Chrome, Windows". */
export function deviceName(agent?: string | null) {
  if (!agent) return "Bilinmeyen cihaz";
  // Sıra önemli: Edge ve Chrome kendini Safari olarak da tanıtır.
  const browser = [["Edg/", "Edge"], ["Chrome/", "Chrome"], ["Firefox/", "Firefox"], ["Safari/", "Safari"]].find(([key]) => agent.includes(key))?.[1] ?? "Tarayıcı";
  // iPhone tarayıcısı "like Mac OS X" de yazdığı için önce iPhone aranır.
  const system = [["Windows", "Windows"], ["iPhone", "iPhone"], ["Android", "Android"], ["Mac OS", "macOS"]].find(([key]) => agent.includes(key))?.[1] ?? "Cihaz";
  return `${browser}, ${system}`;
}
