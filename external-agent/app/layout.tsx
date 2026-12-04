export const metadata = { title: "Bindr external agent" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#02060c", color: "#e3ebf5", margin: 0, padding: 32 }}>{children}</body>
    </html>
  );
}
