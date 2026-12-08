import "@fontsource-variable/dm-sans";
import "@fontsource-variable/newsreader";
import "@fontsource-variable/newsreader/wght-italic.css";
import "./globals.css";
import Link from "next/link";
import {WalletProvider,WalletButton} from "../lib/wallet";
const canonicalSite = process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL : "http://localhost:3000");
export const metadata={title:{default:"Edition — Trade your worldview",template:"%s | Edition"},description:"Read a story. Make your call. Compare your judgment. Explore real Solana prediction markets through independent editions.",applicationName:"Edition",metadataBase:new URL(canonicalSite)};
export default function RootLayout({children}){return <html lang="en"><body><a className="skip-link" href="#content">Skip to content</a><WalletProvider><header className="masthead"><div className="shell masthead-inner"><Link href="/" className="brand" aria-label="Edition home"><span className="brand-mark">E<span>.</span></span><span>edition<span className="brand-dot">.</span></span></Link><nav aria-label="Main navigation"><Link href="/">Discover</Link><Link href="/markets">Markets</Link><Link href="/publish">Publish</Link><Link href="/following">Following</Link><Link href="/portfolio">Portfolio</Link></nav><WalletButton/></div></header><main id="content">{children}</main><footer className="footer shell"><div><Link href="/" className="footer-brand">edition.</Link><p>Independent perspectives. Shared futures.</p></div><div><Link href="/about">How it works & risk</Link><span>Solana mainnet · Jupiter Prediction</span><span>No custody. No automatic trading.</span></div></footer></WalletProvider></body></html>}
