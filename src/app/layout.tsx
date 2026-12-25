import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MudraCoach — Live AI Pose, Rehab & Indian Nutrition Coach | Sarvam AI",
  description:
    "Real-time browser webcam biomechanics coach speaking instant <250ms form cues in 10 Indian languages, powered by Sarvam Prism, 105B, Saaras v4, Bulbul v4 Flash, Document AI, Dictate & Mayura.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#070b14] text-slate-100 antialiased hud-grid">
        {children}
      </body>
    </html>
  );
}
