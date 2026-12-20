import { Inter } from "next/font/google";

import { AccountProvider } from "@/lib/account";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata = {
  title: "LearnLens - learn from any lecture video",
  description:
    "Watch lectures with live transcripts, slides, quizzes, focus tracking and a final report.",
};

// runs before paint so dark mode doesn't flash
const themeScript = `
try {
  const theme = localStorage.getItem("theme") || "system";
  const dark =theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  if (dark) document.documentElement.classList.add("dark");
} catch (e) {}
`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <link rel="preconnect" href="https://www.youtube.com" />
        <link rel="preconnect" href="https://s.ytimg.com" />
        <link rel="preconnect" href="https://i.ytimg.com" />
      </head>
      <body className="min-h-dvh bg-slate-50 text-slate-900 antialiased">
        <AccountProvider>{children}</AccountProvider>
      </body>
    </html>
  );
}
