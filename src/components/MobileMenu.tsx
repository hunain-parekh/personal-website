"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import styles from "./Portfolio.module.css";

const LINKS = [["/work", "Case studies"], ["/approach", "How I work"], ["/about", "Journey"]] as const;

// Phone-only menu: one button in the header, a full-screen ink panel with the same three links and the contact button.
export default function MobileMenu() {
  const [open, setOpen] = useState(false);
  const path = usePathname();

  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = ""; removeEventListener("keydown", onKey); };
  }, [open]);

  return <>
    <button type="button" className={styles.menuButton} aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>{open ? "Close" : "Menu"}</button>
    <div id="menu" className={styles.menu} hidden={!open}>
      <nav aria-label="Main navigation">{LINKS.map(([href, label], i) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined} style={{ "--i": i } as React.CSSProperties}>{label}</Link>)}</nav>
      <div className={styles.menuFoot} style={{ "--i": 3 } as React.CSSProperties}>
        <Link className={styles.headerContact} href="/#contact" onClick={() => setOpen(false)}>Let’s talk</Link>
        <a href="mailto:hunain.parekh@hotmail.com">hunain.parekh@hotmail.com</a>
      </div>
    </div>
  </>;
}
