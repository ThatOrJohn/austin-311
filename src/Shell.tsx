import React, { useEffect, useState } from "react";
import { NAV, LOGO, NOTES, current, footer } from "./site.mjs";

const title = (s: string) => s[0].toUpperCase() + s.slice(1);
const paths = {
  rise: "M2 18l7-8 5 4 8-9 M15 5h7v7",
  fall: "M2 6l7 8 5-4 8 9 M15 19h7v-7",
  check: "M3 12l6 6L21 5",
  chevron: "M9 6l6 6-6 6",
  back: "M15 6l-6 6 6 6",
  close: "M5 5l14 14 M19 5L5 19",
  pin: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  near: "M12 2v4 M12 18v4 M2 12h4 M18 12h4 M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0",
  star: "M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.3L12 17.4l-5.6 3 1.1-6.3L3 9.7l6.2-.9z",
  map: "M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3z M9 2v17 M15 5v17",
  date: "M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4",
  share: "M12 15V2 M7 7l5-5 5 5 M4 12v9h16v-9",
  stats: "M4 20v-7 M11 20V4 M18 20V9",
  light:
    "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 1v2 M12 21v2 M1 12h2 M21 12h2 M4 4l1.5 1.5 M18.5 18.5L20 20 M20 4l-1.5 1.5 M5.5 18.5 4 20",
  dark: "M21 14A10 10 0 0 1 10 3a9.5 9.5 0 1 0 11 11Z",
  system: "M2 4h20v13H2z M12 17v4 M8 21h8",
};
export type IconName = keyof typeof paths;

export function Icon({ name, fill = false }: { name: IconName; fill?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="2"
      fill={fill ? "currentColor" : "none"}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

function Theme() {
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem("theme");
    return saved === "light" || saved === "dark" ? saved : "system";
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);
  return (
    <label className="theme" title={"Theme: " + title(theme)}>
      <Icon name={theme as IconName} />
      <select
        aria-label="Theme"
        value={theme}
        onChange={(e) => setTheme(e.target.value)}
      >
        {["system", "light", "dark"].map((t) => (
          <option key={t} value={t}>
            {title(t)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Header({ children }: { children?: React.ReactNode }) {
  const here = current(location.pathname);
  return (
    <>
      <a className="skip" href="#main">Skip to main content</a>
      <header className="site-header">
        <div>
          <a className="brand" href="/">
            <span dangerouslySetInnerHTML={{ __html: LOGO }} />
            Mostly Complainty
          </a>
          <nav aria-label="Site">
            {NAV.map(([href, name]) => (
              <a key={href} href={href} aria-current={href === here ? "page" : undefined}>
                {name}
              </a>
            ))}
          </nav>
          <Theme />
          {children}
        </div>
      </header>
    </>
  );
}

const markup = { __html: footer(NOTES) };
export const Footer = () => (
  <footer className="site-footer" dangerouslySetInnerHTML={markup} />
);
