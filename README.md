<p align="center">
  <img src="./public/next.svg" alt="Next.js" height="70">
</p>

# Kissper Scraper

Kissper is a focused web-scraping workbench built with Next.js, React, and TypeScript. It accepts a public page URL, retrieves its HTML through a server-side API, and presents the source and structural overview in a browser-based interface.

The application is designed for quick inspection of public web pages. It supports URL-only scraping or targeted extraction through an optional CSS selector, so developers can inspect a complete document or isolate a specific element for review.

## Overview

The workbench provides two connected views:

- **Scrape:** Submit a public HTTP or HTTPS URL, optionally narrow the HTML result with a CSS selector, and inspect HTML, CSS, and JavaScript in separate panes.
- **Run history:** Review requests made during the current browser session and reload a previous URL and selector for another scrape.

Each completed scrape includes the final response URL, HTTP status, response size, page title, heading outline, link count, image count, and missing-image-alt count. The raw HTML can also be downloaded as a `.html` file.

## Features

- Public URL validation with DNS and SSRF protection
- Redirect handling for public HTTP and HTTPS pages
- Optional CSS selector matching in the browser
- Inline and linked CSS and JavaScript source collection
- Page outline with document title and H1 to H4 headings
- Image accessibility summary
- HTML source download
- Session-local run history
- Loading, success, and error states
- Responsive interface with reduced-motion support

## Technology

- [Next.js](https://nextjs.org/) 16
- React 19
- TypeScript
- Tailwind CSS 4
- Server-side Web APIs
- DOMParser for client-side page analysis

## Getting Started

Install the dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in a browser.

## Available Scripts

- `npm run dev`: Start the Next.js development server.
- `npm run build`: Create a production build.
- `npm run start`: Run the production build.
- `npm run lint`: Run ESLint.

## Project Structure

```text
src/app/
  page.tsx                 Main application entry
  kissper-workbench.tsx    Scraping and history interface
  products/page.tsx        Alternate route using the workbench
  api/scrape/route.ts      Server-side public-page scraper
  globals.css              Application styles
public/                    Static assets
```

## Scraping Limits

The scraper is restricted to public HTTP and HTTPS targets. It rejects private or reserved network addresses, localhost hosts, credential-bearing URLs, non-standard ports, non-HTML responses, oversized responses, and requests that exceed the configured timeout.

The HTML response is limited to 2 MB. Up to 12 external CSS or JavaScript assets can be fetched per scrape, each limited to 256 KB. Redirects are limited to three hops, and each scrape request has a 15-second overall timeout.
