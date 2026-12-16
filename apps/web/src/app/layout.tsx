import type { Metadata } from "next";
import { AuthProvider } from "@/lib/auth-context";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    // Short tab title so it isn't truncated in narrow browser tabs.
    default: "RCF - AuditFlow ISO",
    template: "%s | RCF - AuditFlow ISO",
  },
  description: "Internal ISO Audit System for RECAFCO",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full antialiased">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
