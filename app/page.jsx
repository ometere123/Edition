import Home from "../components/Home";

export const metadata = {
  alternates: { canonical: "/" },
  openGraph: {
    title: "Edition — Trade your worldview",
    description:
      "Read, forecast and compare your judgment with live prediction markets.",
    url: "/",
    siteName: "Edition",
  },
  twitter: { card: "summary_large_image" },
};

export default function Page() {
  return <Home />;
}
