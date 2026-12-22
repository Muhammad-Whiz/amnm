<div align="center">

<img src="assets/banner.svg" alt="AM&M — Abdullah Mine & Minerals" width="100%" />

# AM&M — Abdullah Mine & Minerals

> Public company site with Turso-backed data layer

![Next.js](https://img.shields.io/badge/Next.js-16-black?style=for-the-badge&logo=next.js) ![TypeScript](https://img.shields.io/badge/TypeScript-5.0-3178c6?style=for-the-badge&logo=typescript&logoColor=white) ![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06b6d4?style=for-the-badge&logo=tailwindcss&logoColor=white) ![License](https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge) ![Status](https://img.shields.io/badge/Status-Live-success?style=for-the-badge)

</div>


<div align="center">

### 🔗 Live demo

**[Open the live site here](https://amnm-whizz1.vercel.app)**

</div>

<div align="center">

## Meet the mascot

<img src="assets/mascot.svg" alt="AM&M — Abdullah Mine & Minerals mascot" width="200" />

*Every Muhammad-Whiz project ships with its own animated mascot — this one was drawn just for **AM&M — Abdullah Mine & Minerals**.*

<img src="assets/divider.svg" width="400" />

</div>

## About

The public site for Abdullah Mine & Minerals: company profile, products and inquiry flows backed by a Turso libSQL data layer (Prisma driver adapter).

## Features

- Company profile & products
- Inquiry/contact flows
- Turso libSQL persistence (Prisma adapter)
- Environment-aware DB client
- Responsive corporate design
- SEO-ready pages

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 · TypeScript · Tailwind CSS · Prisma · LibSQL/Turso |
| Language | TypeScript (strict) |
| Styling | Tailwind CSS |
| Hosting | Vercel |

## Getting started

```bash
# clone
git clone https://github.com/Muhammad-Whiz/amnm.git
cd amnm

# install
npm install

# run the dev server
npm run dev

# production build
npm run build
```

## Environment

No real credentials are stored in this repository. If the app needs environment
variables, create a `.env` with your own values (placeholders only — see
`prisma/schema.prisma` for the expected `DATABASE_URL` shape).

## Project structure

```
amnm/
├── src/            # application source (Next.js App Router)
├── public/         # static assets
├── assets/         # README banner + mascot
├── package.json
├── prisma/         # database schema
└── README.md
```

## License

Released under the [MIT License](LICENSE).

---

<div align="center">

Built by **[Muhammad Hammad](https://github.com/Muhammad-Whiz)** · Islamabad / Abbottabad, Pakistan

</div>
