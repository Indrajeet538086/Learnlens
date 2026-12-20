"use client";

import {
  BarChart3,
  BookOpen,
  Clock,
  GraduationCap,
  History,
  Home,
  Library,
  Menu,
  Moon,
  Search,
  Settings,
  Sun,
  Upload,
  UserCircle,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";

import { useAccount } from "@/lib/account";
import { api } from "@/lib/api";
import { markActive } from "@/lib/idle";
import { announce } from "@/lib/session";
import UploadDialog from "./UploadDialog";

export const SUBJECTS = [
  "Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "Computer Science",
  "Programming",
  "Data Structures",
  "Machine Learning",
  "Economics",
  "History",
  "English Grammar",
  "Geography",
];

// the frame around every page: top bar and sidebar
export default function AppShell(props) {
  const compact = props.compact === true;
  const requireLogin = props.requireLogin === true;
  const { user, ready, goToLogin } = useAccount();
  const [sidebarOpen, setSidebarOpen] = useState(!compact);
  const [drawerOpen, setDrawerOpen] = useState(false); // sidebar panel on phones
  const [uploadOpen, setUploadOpen] = useState(false);

  // wide screen: wide/narrow sidebar, phone: open the panel
  function toggleMenu() {
    if (window.matchMedia("(min-width: 768px)").matches) {
      setSidebarOpen(!sidebarOpen);
    } else {
      setDrawerOpen(!drawerOpen);
    }
  }

  useEffect(() => {
    if (requireLogin && ready && !user) goToLogin();
  }, [requireLogin, ready, user, goToLogin]);

  let canShow = false;
  if (ready && (user || !requireLogin)) canShow = true;

  function openUpload() {
    if (user) {
      setUploadOpen(true);
    } else {
      goToLogin();
    }
  }

  return (
    <div className="min-h-dvh bg-slate-50">
      <Suspense>
        <TopBar onMenu={toggleMenu} onUpload={openUpload} />
      </Suspense>

      {drawerOpen && (
        <div className="fixed inset-x-0 top-14 bottom-0 z-30 md:hidden print:hidden">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative h-full w-64 overflow-y-auto bg-surface shadow-xl">
            <Suspense>
              <Sidebar open drawer onNavigate={() => setDrawerOpen(false)} />
            </Suspense>
          </div>
        </div>
      )}

      <div className="flex">
        <Suspense>
          <Sidebar open={sidebarOpen} />
        </Suspense>
        <main className="min-w-0 flex-1">
          {canShow ? props.children : <PageLoader />}
        </main>
      </div>

      {uploadOpen && <UploadDialog onClose={() => setUploadOpen(false)} />}
    </div>
  );
}

// watches the "dark" class on <html> and calls onChange when it changes
function watchDarkClass(onChange) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return function () {
    observer.disconnect();
  };
}

function pageIsDark() {
  return document.documentElement.classList.contains("dark");
}

// on the server there is no page yet, so it is never dark there
function serverIsDark() {
  return false;
}

// true while the page is in dark mode
function useIsDark() {
  return useSyncExternalStore(watchDarkClass, pageIsDark, serverIsDark);
}

function PageLoader() {
  return (
    <div className="flex h-[calc(100dvh-3.5rem)] items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
    </div>
  );
}

function TopBar(props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, ready, updateSettings, goToLogin, logout } = useAccount();
  let startQuery = searchParams.get("q");
  if (!startQuery) startQuery = "";
  const [query, setQuery] = useState(startQuery);
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();

  // the accounts logged in on this device (loaded when the menu opens)
  const [accounts, setAccounts] = useState([]);

  function toggleMenu() {
    if (!menuOpen) {
      api("/auth/accounts")
        .then(function (data) {
          setAccounts(data.accounts);
        })
        .catch(function () {});
    }
    setMenuOpen(!menuOpen);
  }

  // change to another account on this device, then start again on the home page
  function switchTo(id) {
    api("/auth/switch", "POST", { id: id })
      .then(function () {
        markActive();
        announce("session");
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full page load on purpose: every part of the app starts fresh
        window.location.href = "/";
      })
      .catch(function () {
        // that login ran out: log in to it again
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full page load on purpose
        window.location.href = `/login?add=1&next=${encodeURIComponent(pathname)}`;
      });
  }

  // every account except the one in use
  const otherAccounts = [];
  for (const account of accounts) {
    if (user && account.id !== user.id) otherAccounts.push(account);
  }

  function search(e) {
    e.preventDefault();
    if (query.trim().length >= 2) {
      router.push(`/search?q=${encodeURIComponent(query.trim())}`);
    }
  }

  const isDark = useIsDark();

  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-slate-200 bg-surface/90 px-4 backdrop-blur print:hidden">
      <button
        onClick={props.onMenu}
        className="rounded-full p-2 text-slate-600 hover:bg-slate-100"
        aria-label="Menu"
      >
        <Menu size={20} />
      </button>
      <Link href="/" className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
          <GraduationCap size={18} />
        </span>
        <span className="hidden text-lg font-semibold tracking-tight sm:block">
          LearnLens
        </span>
      </Link>

      <form onSubmit={search} className="mx-auto flex w-full max-w-xl">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search lectures"
          className="w-full rounded-l-full border border-slate-300 bg-surface px-4 py-1.5 text-sm outline-none focus:border-indigo-500"
        />
        <button
          className="rounded-r-full border border-l-0 border-slate-300 bg-slate-100 px-5 text-slate-600 hover:bg-slate-200"
          aria-label="Search"
        >
          <Search size={18} />
        </button>
      </form>

      <button
        onClick={() => updateSettings({ theme: isDark ? "light" : "dark" })}
        // wait until we know who is logged in, so the change gets saved
        disabled={!ready}
        className="rounded-full p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-50"
        aria-label={isDark ? "Light mode" : "Dark mode"}
        title={isDark ? "Light mode" : "Dark mode"}
      >
        {isDark ? <Sun size={20} /> : <Moon size={20} />}
      </button>

      <button
        onClick={props.onUpload}
        className="hidden items-center gap-2 rounded-full border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100 sm:flex"
      >
        <Upload size={16} /> Upload
      </button>

      {ready && !user && (
        <button
          onClick={() => goToLogin()}
          className="flex items-center gap-2 rounded-full border border-slate-300 px-3 py-1.5 text-sm font-medium text-indigo-600 hover:bg-indigo-50"
        >
          <UserCircle size={18} /> Sign in
        </button>
      )}

      {user && (
        <div className="relative">
          <button
            onClick={toggleMenu}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white"
            aria-label="Account"
          >
            {user.name.charAt(0).toUpperCase()}
          </button>
          {menuOpen && (
            <div className="absolute right-0 mt-2 w-60 rounded-xl border border-slate-200 bg-surface p-2 shadow-lg">
              <div className="border-b border-slate-100 px-3 pb-2">
                <p className="font-medium">{user.name}</p>
                <p className="truncate text-sm text-slate-500">{user.email}</p>
              </div>
              {otherAccounts.length > 0 && (
                <div className="mt-1 border-b border-slate-100 pb-1">
                  <p className="px-3 py-1 text-xs font-semibold tracking-wide text-slate-400 uppercase">
                    Switch account
                  </p>
                  {otherAccounts.map((account) => (
                    <button
                      key={account.id}
                      onClick={() => switchTo(account.id)}
                      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-slate-100"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold text-slate-700">
                        {account.name.charAt(0).toUpperCase()}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">
                          {account.name}
                        </span>
                        <span className="block truncate text-xs text-slate-500">
                          {account.email}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <Link
                href={`/login?add=1&next=${encodeURIComponent(pathname)}`}
                className="mt-1 block rounded-lg px-3 py-2 text-sm hover:bg-slate-100"
              >
                Add another account
              </Link>
              <Link
                href="/settings"
                className="block rounded-lg px-3 py-2 text-sm hover:bg-slate-100"
              >
                Settings
              </Link>
              {user.role === "admin" && (
                <Link
                  href="/admin"
                  className="block rounded-lg px-3 py-2 text-sm hover:bg-slate-100"
                >
                  Admin dashboard
                </Link>
              )}
              <button
                onClick={logout}
                className="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100"
              >
                Log out
              </button>
            </div>
          )}
        </div>
      )}
    </header>
  );
}

// drawer = true when shown inside the slide-in panel on phones
function Sidebar(props) {
  const open = props.open;
  const drawer = props.drawer === true;
  const pathname = usePathname();
  const chip = useSearchParams().get("chip");
  const { user } = useAccount();

  const links = [
    { href: "/", label: "Home", icon: Home },
    { href: "/saved", label: "Watch later", icon: Clock },
    { href: "/history", label: "History", icon: History },
    { href: "/library", label: "My library", icon: Library },
    { href: "/settings", label: "Settings", icon: Settings },
  ];
  // only admins see this link (the server checks the role too)
  if (user && user.role === "admin") {
    links.push({ href: "/admin", label: "Admin", icon: BarChart3 });
  }

  // the link of the page we are on is highlighted
  function isActive(href) {
    if (href === "/") return pathname === "/" && !chip;
    return pathname === href;
  }

  // classes for the sidebar and for each link
  let asideClass = "";
  if (drawer) {
    asideClass = "py-3";
  } else {
    asideClass =
      "sticky top-14 hidden h-[calc(100dvh-3.5rem)] shrink-0 overflow-y-auto border-r border-slate-200 bg-surface py-3 md:block print:hidden";
  }
  if (open) asideClass += " w-60 px-3";
  else asideClass += " w-[72px] px-2";

  let linkShape = "flex-col gap-1 py-3 text-center text-[10px]";
  if (open) linkShape = "gap-4 px-3 py-2";

  return (
    <aside className={asideClass}>
      {links.map((link) => {
        const Icon = link.icon;
        return (
          <Link
            key={link.href}
            href={link.href}
            onClick={props.onNavigate}
            className={`flex items-center rounded-lg text-sm ${linkShape} ${
              isActive(link.href)
                ? "bg-indigo-50 font-medium text-indigo-700"
                : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <Icon size={20} />
            {link.label}
          </Link>
        );
      })}

      {open && (
        <>
          <p className="mt-5 mb-1 px-3 text-xs font-semibold tracking-wide text-slate-400 uppercase">
            Subjects
          </p>
          {SUBJECTS.map((subject) => (
            <Link
              key={subject}
              href={`/?chip=${encodeURIComponent(subject)}`}
              onClick={props.onNavigate}
              className={`flex items-center gap-4 rounded-lg px-3 py-2 text-sm ${
                chip === subject
                  ? "bg-indigo-50 font-medium text-indigo-700"
                  : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              <BookOpen size={18} className="text-slate-400" />
              {subject}
            </Link>
          ))}
        </>
      )}
    </aside>
  );
}
