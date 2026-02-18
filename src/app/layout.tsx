import type { Metadata } from "next"
import { Geist } from "next/font/google"
import "./globals.css"

const geist = Geist({
  subsets: ["latin"],
})

export const metadata: Metadata = {
  title: "Agent Ready — Is your website ready for AI agents?",
  description: "Scan any website and get an agent readiness score. Check robots.txt, llms.txt, structured data, WebMCP, and more.",
  openGraph: {
    title: "Agent Ready",
    description: "How well does your website support AI agents? Scan and find out.",
    type: "website",
    url: "https://agentready.dev",
  },
  twitter: {
    card: "summary_large_image",
    title: "Agent Ready",
    description: "How well does your website support AI agents? Scan and find out.",
  },
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className="dark">
      <body className={`${geist.className} bg-black text-white antialiased`}>
        {children}
      </body>
    </html>
  )
}
