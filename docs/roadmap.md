# Roadmap

Ideas we intend to build. Shipped work belongs in the [README](../README.md) and the other docs.

## 311 Wrapped 2026

**Status:** Next up, not started. **Target:** before January 1, 2027.

A shareable year in review for each neighborhood, with its most reported category, busiest day and change from 2025, plus a citywide edition.

**Starting point.** [pages.mjs](../pages.mjs) already builds a page for each of 65 planning areas, with top categories and busiest days across the whole replay archive. Wrapped needs the same figures split by year. Everything comes from the public archive, so no model, API or data collection changes are needed.

**Comparison period.** The archive ends December 18, 2026. Compare January 1 – December 18 in both years, 352 days each, and show those dates on every card. Citywide for that period:

| Reports | 2025 | 2026 | Change |
|---|---:|---:|---:|
| All categories | 72,141 | 78,343 | +9% |
| Parking enforcement | 18,621 | 24,156 | +30% |
| Obstructions | 2,848 | 3,971 | +39% |
| Parking meters | 1,636 | 749 | −54% |

**Settle before building**

- Full year or through December 18. Live calls start December 20, so December 19 is in neither public record. December 31 settles around January 4. A true full-year edition would miss the target date and need a source for December 19.
- Shared hexagons. 38 of the 57 hexagons on neighborhood pages belong to more than one area, so neighbors will share some of the same reports. Say so on the card and never add areas together.
- Small counts. Set a minimum number of reports before showing a percentage change.
- Format. Choose between a section on each neighborhood page, a separate page or a share image.

**Wording.** Describe reports, not street conditions or the people who live there. A rise can reflect reporting habits. Keep replay accuracy separate from live results.
