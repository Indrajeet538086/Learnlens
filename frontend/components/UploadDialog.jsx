"use client";

import { FileVideo, Link2, UploadCloud, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { api } from "@/lib/api";
import { openYoutube } from "@/lib/openYoutube";

// popup to add a lecture: upload a file or paste a youtube link
export default function UploadDialog(props) {
  const router = useRouter();
  const onClose = props.onClose;
  const [tab, setTab] = useState("file");
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [link, setLink] = useState("");
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const running = useRef(null); // upload in progress, so it can be cancelled

  function cancelUpload() {
    if (running.current) running.current.abort();
  }

  function close() {
    cancelUpload();
    onClose();
  }

  // Escape closes the popup
  useEffect(() => {
    function onKey(e) {
      if (e.key !== "Escape") return;
      if (running.current) running.current.abort();
      onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  function pickFile(picked) {
    if (!picked) return;
    setFile(picked);
    if (!title) {
      setTitle(picked.name.replace(/\.[^.]+$/, ""));
    }
  }

  function onDrop(e) {
    e.preventDefault();
    pickFile(e.dataTransfer.files[0]);
  }

  async function addLink(e) {
    e.preventDefault();
    setError("");
    try {
      const path = await openYoutube(link);
      router.push(path);
      onClose();
    } catch (err) {
      setError(err.message);
    }
  }

  async function upload(e) {
    e.preventDefault();
    if (!file) return;
    setError("");

    // quick call first so the login token is refreshed before the long upload
    await api("/videos").catch(function () {});

    // the title must come before the file
    let videoTitle = title;
    if (!videoTitle) videoTitle = file.name;
    const form = new FormData();
    form.append("title", videoTitle);
    form.append("file", file);

    // XMLHttpRequest because fetch can't report upload progress
    const request = new XMLHttpRequest();
    request.open("POST", "/api/videos/upload");
    request.withCredentials = true;
    request.upload.onprogress = function (event) {
      setProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = function () {
      // the response may not be JSON
      let data = {};
      try {
        let text = request.responseText;
        if (!text) text = "{}";
        data = JSON.parse(text);
      } catch {}
      if (request.status >= 200 && request.status < 300) {
        router.push(`/watch/${data.id}`);
        onClose();
      } else {
        setProgress(null);
        if (typeof data.message === "string") {
          setError(data.message);
        } else {
          setError("Upload failed");
        }
      }
    };
    request.onerror = function () {
      setProgress(null);
      setError("Upload failed, check your connection");
    };
    request.onabort = function () {
      setProgress(null);
    };
    running.current = request;
    setProgress(0);
    request.send(form);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add a lecture"
        className="w-full max-w-lg rounded-2xl bg-surface shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 className="text-lg font-semibold">Add a lecture</h2>
          <button
            onClick={close}
            className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm font-medium">
            <button
              onClick={() => setTab("file")}
              className={`flex items-center justify-center gap-2 rounded-md py-2 ${tab === "file" ? "bg-surface shadow-sm" : "text-slate-500"}`}
            >
              <FileVideo size={16} /> Upload file
            </button>
            <button
              onClick={() => setTab("link")}
              className={`flex items-center justify-center gap-2 rounded-md py-2 ${tab === "link" ? "bg-surface shadow-sm" : "text-slate-500"}`}
            >
              <Link2 size={16} /> YouTube link
            </button>
          </div>
        </div>

        {tab === "file" ? (
          <form onSubmit={upload} className="space-y-4 p-6">
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={onDrop}
              className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 px-4 py-10 text-center hover:border-indigo-400 hover:bg-indigo-50/40"
            >
              <UploadCloud className="text-indigo-500" size={36} />
              <span className="font-medium">
                {file ? file.name : "Drag a video here or click to choose"}
              </span>
              <span className="text-xs text-slate-500">
                MP4, WebM or MOV, up to 1 GB
              </span>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                className="hidden"
                onChange={(e) => pickFile(e.target.files[0])}
              />
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title"
              maxLength={300}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
            {progress !== null ? (
              <div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
                  <button
                    type="button"
                    onClick={cancelUpload}
                    className="text-rose-600 hover:underline"
                  >
                    Cancel upload
                  </button>
                  <span>Uploading {progress}%</span>
                </div>
              </div>
            ) : (
              <button
                disabled={!file}
                className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                Upload and start watching
              </button>
            )}
          </form>
        ) : (
          <form onSubmit={addLink} className="space-y-4 p-6">
            <input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              required
            />
            <button className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-medium text-white hover:bg-indigo-700">
              Start watching
            </button>
          </form>
        )}

        {error && (
          <p className="mx-6 mb-6 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
