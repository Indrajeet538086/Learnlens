"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { api, ApiError } from "./api";
import { useIdleLogout } from "./idle";
import { announce, listenForChanges } from "./session";

export const DEFAULT_SETTINGS = {
  theme: "system",
  captions: false,
  playbackSpeed: 1,
  cameraAutoStart: true,
  alertSound: true,
  alertSensitivity: "normal",
  pauseWhenDistracted: true,
  pauseHistory: false,
};

// saved in localStorage too so the layout script can read it before load
export function applyTheme(theme) {
  localStorage.setItem("theme", theme);
  let dark = false;
  if (theme === "dark") {
    dark = true;
  } else if (theme === "system") {
    dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  document.documentElement.classList.toggle("dark", dark);
}

// returns the user, null (nobody) or "unknown" when the server can't be reached
async function fetchMe() {
  try {
    const data = await api("/auth/session");
    return data.user;
  } catch (error) {
    if (error instanceof ApiError) return null;
    return "unknown";
  }
}

function makeSavedSet(list) {
  const ids = new Set();
  for (let i = 0; i < list.length; i++) {
    ids.add(list[i].youtubeId);
  }
  return ids;
}

// the user was idle too long: log out of every account on this device and show the login page
async function logoutBecauseIdle() {
  await api("/auth/logout-all", "POST").catch(function () {});
  announce("session");
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full page load on purpose: every part of the app starts fresh
  window.location.assign("/login?idle=1");
}

const AccountContext = createContext(null);

export function useAccount() {
  const account = useContext(AccountContext);
  if (!account) {
    throw new Error("useAccount must be used inside <AccountProvider>");
  }
  return account;
}

// loads the user, settings and saved list once for every page
export function AccountProvider({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [savedIds, setSavedIds] = useState(new Set());
  const [profile, setProfile] = useState(null);

  // log out after IDLE_MINUTES without using the site
  useIdleLogout(user !== null, logoutBecauseIdle);

  useEffect(() => {
    async function load() {
      try {
        let me = await fetchMe();
        if (me === "unknown") me = null;
        if (me) {
          const [mySettings, saved, myProfile] = await Promise.all([
            api("/account/settings"),
            api("/account/saved"),
            // profile is optional, carry on without it
            api("/account/profile").catch(function () {
              return { profile: null };
            }),
          ]);
          setUser(me);
          setSettings(mySettings);
          setSavedIds(makeSavedSet(saved));
          setProfile(myProfile.profile);
          applyTheme(mySettings.theme);
        }
      } finally {
        setReady(true);
      }
    }
    load();
  }, []);

  // load settings, saved list and profile again (another tab changed them)
  const refreshAccount = useCallback(async () => {
    try {
      const [mySettings, saved, myProfile] = await Promise.all([
        api("/account/settings"),
        api("/account/saved"),
        api("/account/profile").catch(function () {
          return { profile: null };
        }),
      ]);
      setSettings(mySettings);
      setSavedIds(makeSavedSet(saved));
      setProfile(myProfile.profile);
      applyTheme(mySettings.theme);
    } catch {
      // not now: the page asks again when it is shown next
    }
  }, []);

  // latest values for the listeners below
  const userRef = useRef(null);
  const readyRef = useRef(false);
  useEffect(() => {
    userRef.current = user;
    readyRef.current = ready;
  });

  // keep every open page in sync about who is logged in
  useEffect(() => {
    const stopListening = listenForChanges(function (change) {
      if (change === "session") {
        window.location.reload();
      } else {
        refreshAccount();
      }
    });

    // page restored from the back/forward cache: reload it
    function onPageShow(event) {
      if (event.persisted) window.location.reload();
    }

    // when the page is shown again, reload if the logged in user changed
    let lastCheck = 0;
    async function checkSession() {
      if (document.visibilityState !== "visible") return;
      if (!readyRef.current) return;
      if (Date.now() - lastCheck < 3000) return; // focus and visibility fire together
      lastCheck = Date.now();
      const me = await fetchMe();
      if (me === "unknown") return;
      let newId = null;
      if (me) newId = me.id;
      let oldId = null;
      if (userRef.current) oldId = userRef.current.id;
      if (newId !== oldId) {
        window.location.reload();
      }
    }

    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", checkSession);
    document.addEventListener("visibilitychange", checkSession);
    return () => {
      stopListening();
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", checkSession);
      document.removeEventListener("visibilitychange", checkSession);
    };
  }, [refreshAccount]);

  // send visitors to the login page, then back to next
  const goToLogin = useCallback(
    (next) => {
      let target = next;
      if (next === undefined || next === null) {
        target = pathname + window.location.search;
      }
      router.push(`/login?next=${encodeURIComponent(target)}`);
    },
    [router, pathname],
  );

  const logout = useCallback(async () => {
    await api("/auth/logout", "POST").catch(function () {});
    announce("session");
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full page load on purpose: every part of the app starts fresh
    window.location.assign("/");
  }, []);

  // delete the account, then do a full page load on the home page
  const deleteAccount = useCallback(async (password) => {
    await api("/account", "DELETE", { password });
    announce("session");
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full page load on purpose: every part of the app starts fresh
    window.location.assign("/");
  }, []);

  const updateSettings = useCallback(
    async (changes) => {
      const updated = {};
      for (const key in settings) {
        updated[key] = settings[key];
      }
      for (const key in changes) {
        updated[key] = changes[key];
      }
      setSettings(updated);
      if (changes.theme) applyTheme(changes.theme);
      if (user) {
        setSettings(await api("/account/settings", "PUT", changes));
        announce("account");
      }
    },
    [settings, user],
  );

  const saveProfile = useCallback(async (changes) => {
    setProfile(await api("/account/profile", "PUT", changes));
    announce("account");
  }, []);

  const resetProfile = useCallback(async () => {
    await api("/account/profile", "DELETE");
    setProfile(null);
    announce("account");
  }, []);

  const toggleSaved = useCallback(
    async (video) => {
      if (!user) return goToLogin();
      const next = new Set(savedIds);
      if (savedIds.has(video.youtubeId)) {
        next.delete(video.youtubeId);
        setSavedIds(next);
        await api(`/account/saved/${video.youtubeId}`, "DELETE");
      } else {
        next.add(video.youtubeId);
        setSavedIds(next);
        await api("/account/saved", "POST", {
          youtubeId: video.youtubeId,
          title: video.title,
          channel: video.channel,
          thumbnail: video.thumbnail,
          duration: video.duration,
        });
      }
      announce("account");
    },
    [user, savedIds, goToLogin],
  );

  return (
    <AccountContext.Provider
      value={{
        user,
        ready,
        settings,
        updateSettings,
        savedIds,
        toggleSaved,
        profile,
        saveProfile,
        resetProfile,
        deleteAccount,
        goToLogin,
        logout,
      }}
    >
      {children}
    </AccountContext.Provider>
  );
}
