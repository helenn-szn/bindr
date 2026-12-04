import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "Bindr · agent procurement with rules agents can't talk past",
  description: "Agent procurement on Tachi (Bitcoin) with ENSv2 identities. Agents can be tricked; their financial authority shouldn't depend on their judgment alone.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
