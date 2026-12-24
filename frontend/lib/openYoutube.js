import { api } from "./api";

// add the youtube video to the library and return our watch page path
export async function openYoutube(youtubeId) {
  const video = await api("/videos/youtube", "POST", {
    url: youtubeId,
  });
  return `/watch/${video.id}`;
}
