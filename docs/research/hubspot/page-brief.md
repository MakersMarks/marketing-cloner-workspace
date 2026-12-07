# HubSpot Breeze Assistant Clone

## Route map

- Source: `https://www.hubspot.com/products/artificial-intelligence/breeze-ai-assistant`
- Local homepage: `/`
- Local source-path route: `/products/artificial-intelligence/breeze-ai-assistant`
- Primary implementation: [BreezePage.tsx](/workspaces/marketing-cloner-workspace/src/components/sites/hubspot/BreezePage.tsx)
- Page styles: [globals.css](/workspaces/marketing-cloner-workspace/src/app/globals.css)

## Page structure

1. Blue promotional banner
2. Utility and primary navigation
3. Breadcrumb row
4. AI gradient hero
5. Customer outcome statistics
6. Rotating/interactive three-panel accordion
7. Customer logo row
8. Product demo frame
9. Customer story carousel
10. AI trust section
11. Use-case cards
12. HubSpot product cards
13. FAQ accordion
14. Bottom CTA
15. Footer

## Assets

- Fonts: HubSpot Sans and HubSpot Serif in `public/sites/hubspot/`
- Customer photos: `customer-1.webp`, `customer-2.webp`, `customer-3.webp`
- Use-case cards: `card-1.webp`, `card-2.webp`, `card-3.webp`
- Trust and product icons: `icon-box-*.svg`, `agent-hub.svg`, `custom-agent.png`, `content-remix.png`, `prospecting.png`
- Bottom CTA image: `bottom-cta.png`
- Hero and tab source fallbacks: `hero.webp`, `tab-answer.webp`, `tab-build.webp`, `tab-create.webp`

Some source CDN responses were PNG data served through WebP URLs. The files are retained in the project and the visual content is also represented with local CSS interface mockups to avoid broken or transparent media fallbacks.
