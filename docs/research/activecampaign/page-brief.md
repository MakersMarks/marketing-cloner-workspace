# ActiveCampaign homepage clone

## Route map

- Source: `https://www.activecampaign.com/`
- Local route: `/activecampaign`
- Component: `src/components/sites/activecampaign/ActiveCampaignPage.tsx`
- Scoped styles: `src/app/globals.css` under `.ac-page`
- Assets: `public/sites/activecampaign/`

## Preserved work

The existing HubSpot clone remains on `/` and is owned by `src/components/sites/hubspot/BreezePage.tsx`.
The existing HubSpot assets, layout, and styles were not replaced.

## Implemented structure

- Sticky navy navigation with desktop and mobile states
- Hero and product workbench
- Active Intelligence introduction
- Four-stat band
- Four feature cards
- Work-week section
- MCP/ChatGPT split section
- Marketer unlock cards
- Customer-story carousel
- Built-with-marketers section
- Gradient CTA
- Connector section
- Expandable facts panel
- Footer

## Assets

Real source assets downloaded under `public/sites/activecampaign/` include the feature cards,
customer images, the built-with-marketers image, the product video, and source fonts.
The font files were re-downloaded and verified as valid WOFF2 files.

## Interactions

- Mobile navigation opens and closes
- Story carousel supports previous and next controls
- The facts panel expands and collapses
