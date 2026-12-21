// 75 -> "1:15", 3725 -> "1:02:05"
export function formatTime(totalSeconds) {
  const seconds = Math.floor(totalSeconds % 60);
  const minutes = Math.floor((totalSeconds / 60) % 60);
  const hours = Math.floor(totalSeconds / 3600);

  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${ss}`;
  }
  return `${minutes}:${ss}`;
}

// 1453078 -> "1.4M views"
export function formatViews(views) {
  if (views >= 1_000_000)
    return `${(views / 1_000_000).toFixed(1).replace(".0", "")}M views`;
  if (views >= 1_000) return `${Math.floor(views / 1_000)}K views`;
  return `${views} views`;
}

// "2024-05-01T..." -> "7 months ago"
export function timeAgo(date) {
  const days = Math.floor((Date.now() - new Date(date).getTime()) / 86_400_000);
  if (days < 1) return "today";
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  if (days < 365)
    return `${Math.floor(days / 30)} month${days < 60 ? "" : "s"} ago`;
  const years = Math.floor(days / 365);
  return `${years} year${years === 1 ? "" : "s"} ago`;
}

// colour for a status word used in quizzes and the report
export function statusColor(status) {
  if (status === "Strong")
    return "bg-emerald-50 text-emerald-700 ring-emerald-600/20";
  if (status === "Good") return "bg-sky-50 text-sky-700 ring-sky-600/20";
  if (status === "Needs practice")
    return "bg-amber-50 text-amber-700 ring-amber-600/20";
  if (status === "Weak") return "bg-rose-50 text-rose-700 ring-rose-600/20";
  return "bg-slate-100 text-slate-600 ring-slate-500/20";
}
