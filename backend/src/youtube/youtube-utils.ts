// YouTube categories that hold lessons: 27 = Education, 28 = Science & Technology
const ACADEMIC_CATEGORIES = ["27", "28"];

export function isAcademic(categoryId?: string | null) {
  if (categoryId === undefined || categoryId === null) categoryId = "";
  return ACADEMIC_CATEGORIES.includes(categoryId);
}

// accepts a plain id or a normal YouTube link (watch, youtu.be, shorts, embed, live)
export function findVideoId(text: string) {
  const value = text.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(value)) return value;

  const match = value.match(
    /(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/,
  );
  if (match) return match[1];
  return null;
}

// YouTube durations look like "PT1H2M30S"
export function parseDuration(text?: string | null) {
  if (text === undefined || text === null) text = "";
  const match = text.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return 0;
  const days = Number(match[1] || 0);
  const hours = Number(match[2] || 0);
  const minutes = Number(match[3] || 0);
  const seconds = Number(match[4] || 0);
  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

// titles come with codes like "&amp;" or "&#39;"
export function decodeEntities(text: string) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

// short search phrase from a long title, uses the longest piece
export function topicFromTitle(title: string) {
  const pieces = title.split(/[|\-–:]/);
  for (let i = 0; i < pieces.length; i++) {
    pieces[i] = pieces[i].trim();
  }
  pieces.sort((a, b) => b.length - a.length);
  let main = pieces[0];
  if (main === undefined) main = title;
  return main.split(/\s+/).slice(0, 6).join(" ");
}
