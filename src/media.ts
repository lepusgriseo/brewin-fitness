// A picture, GIF or link per exercise, from the exercise note's `media:` property (one value or a
// list). Pure, no Obsidian imports.
//
//   media:
//     - "[[Push-up.gif]]"                       # a picture or GIF in the vault: shown
//     - https://example.com/how-to-push-up      # a web page: a link, opened in the browser
//
// Only pictures in the vault are shown inline. A web address is never loaded into the view, even if
// it ends in .gif: the plugin makes no network requests (README, Network use).

export const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i;

export type Media = { kind: "image"; target: string } | { kind: "link"; url: string; label: string } | { kind: "note"; target: string };

export function parseMedia(v: unknown): string[] {
  const list = Array.isArray(v) ? v : v == null || v === "" ? [] : [v];
  return list.filter((x) => x != null).map((x) => String(x).trim()).filter(Boolean);
}

export function classifyMedia(raw: string): Media | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) {
    let label = s;
    try {
      label = new URL(s).hostname.replace(/^www\./, "");
    } catch {
      /* keep the text */
    }
    return { kind: "link", url: s, label };
  }
  // [[x.gif]], ![[x.gif|300]], or a plain vault path.
  const m = /^!?\[\[([^\]]+)\]\]$/.exec(s);
  const target = (m ? m[1] : s).split("|")[0].trim();
  if (!target) return null;
  return IMAGE_EXT.test(target) ? { kind: "image", target } : { kind: "note", target };
}
