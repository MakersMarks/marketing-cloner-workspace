import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Put AI agents to work for marketing | Jasper",
  description: "Jasper is the AI operating system for enterprise marketing.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
